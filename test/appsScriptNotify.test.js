// Telling a household their delivery arrived: apps-script/Code.gs against fake Google services.
import { describe, it, expect, beforeEach } from 'vitest';
import { fakeGoogle } from './helpers/fakeGoogle.js';
import { normalizeStreet, normalizeUnit } from '../src/lib/address.js';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64');
let n = 0;
const delivered = (over = {}) => ({
  id: `ev${++n}`,
  type: 'delivered',
  at: new Date().toISOString(),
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
  device: 'abc',
  photo: JPEG,
  ...over,
});

describe('telling the household', () => {
  let g, key;
  const post = (ev) => g.post({ action: 'checkin', key, event: ev });
  const notifiedCell = (row = g.rows.length - 1) => g.rows[row][16];
  /** What TABLE staff would type on the Contacts tab: street, unit, town, email, phone, notify by. */
  const addContact = (...cells) => g.contacts.push(cells);

  beforeEach(() => {
    g = fakeGoogle();
    key = g.ctx.setup();
  });

  it('setup makes a Contacts tab with plain headings, and the Deliveries tab has a "Family notified" column', () => {
    expect(g.contacts[0]).toEqual(['Street', 'Unit', 'Town', 'Email', 'Mobile phone', 'Notify by (email, text or both)']);
    expect(g.rows[0][16]).toBe('Family notified');
  });

  it('adds the new column to a Deliveries tab made by an older version', () => {
    const old = fakeGoogle();
    const sheet = old.ctx.SpreadsheetApp.getActiveSpreadsheet().insertSheet('Deliveries');
    sheet.appendRow(['Received', 'Tapped at', 'Week of', 'Day', 'Route', 'Stop #', 'Street', 'Apt', 'Building', 'Bags', 'What', 'Problem', 'Note', 'Photo', 'Phone ID', 'Event ID']);
    old.ctx.setup();
    expect(old.rows[0]).toHaveLength(17);
    expect(old.rows[0][16]).toBe('Family notified');
  });

  describe('email', () => {
    it('emails the family the photo when a delivery with a photo is recorded', () => {
      addContact('100 Main St', '4B', 'Carrboro', 'family@example.com', '', 'email');
      const res = post(delivered());
      expect(res).toEqual({ ok: true, notified: 'email' });
      expect(g.mail).toHaveLength(1);
      const m = g.mail[0];
      expect(m.to).toBe('family@example.com');
      expect(m.subject).toBe('Your TABLE delivery has arrived');
      expect(m.name).toBe('TABLE');
      expect(m.htmlBody).toContain('cid:photo');
      expect(m.inlineImages.photo.type).toBe('image/jpeg');
      expect(Buffer.from(m.inlineImages.photo.bytes).toString('base64')).toBe(JPEG);
      expect(notifiedCell()).toBe('Email sent');
    });

    it('says when it arrived, in TABLE’s time zone', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered({ at: new Date().toISOString() }));
      expect(g.mail[0].body).toMatch(/arrived at \d{1,2}:\d\d (AM|PM) today\./);
    });

    it('names the weekday when a delivery made with no signal is reported on a later day', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered({ at: new Date(Date.now() - 30 * 3600 * 1000).toISOString() }));
      expect(g.mail[0].body).toMatch(/arrived at \d{1,2}:\d\d (AM|PM) on (Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\./);
    });

    it('never puts the street, unit or route in the message (a mismatch must not leak another family’s address)', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered());
      const all = `${g.mail[0].body} ${g.mail[0].htmlBody} ${g.mail[0].subject}`;
      expect(all).not.toMatch(/Main|4B|Route 01a|Carrboro/);
    });

    it('signs off with the organization name and contact line when TABLE sets them, and escapes them', () => {
      g.props.set('ORG_NAME', 'TABLE <b>Pantry</b>');
      g.props.set('CONTACT_LINE', 'Call 919-555-0100 & ask for Sam.');
      g.props.set('REPLY_TO', 'deliveries@example.org');
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered());
      const m = g.mail[0];
      expect(m.htmlBody).toContain('TABLE &lt;b&gt;Pantry&lt;/b&gt;');
      expect(m.htmlBody).toContain('Call 919-555-0100 &amp; ask for Sam.');
      expect(m.body).toContain('Call 919-555-0100 & ask for Sam.');
      expect(m.replyTo).toBe('deliveries@example.org');
    });
  });

  describe('who gets told', () => {
    it('does nothing for a delivery with no photo', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      expect(post(delivered({ photo: '' }))).toEqual({ ok: true });
      expect(g.mail).toHaveLength(0);
      expect(notifiedCell()).toBe('');
    });

    it('does not tell anyone about an extra photo, a problem, or the start of a route', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered({ type: 'photo' }));
      post(delivered({ type: 'problem', photo: '', reason: 'Other' }));
      post(delivered({ type: 'start', photo: '' }));
      expect(g.mail).toHaveLength(0);
    });

    it('says so when the address is not on the Contacts tab', () => {
      const res = post(delivered());
      expect(notifiedCell()).toBe('No contact on file');
      expect(res.notified).toBe('none');
      expect(g.mail).toHaveLength(0);
    });

    it('tells only families who filled in "Notify by": a listed contact with no choice (or "no") is left alone', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', '');
      post(delivered());
      expect(notifiedCell()).toBe('Not asked to be told');
      addContact('200 Oak Dr', '', '', 'other@example.com', '', 'no');
      post(delivered({ street: '200 Oak Dr', unit: '' }));
      expect(notifiedCell()).toBe('Not asked to be told');
      expect(g.mail).toHaveLength(0);
    });

    it('matches the same address however it is spelled (suffixes, case, "Apt", leading zeros)', () => {
      addContact('100 main street', 'Apt 04b', '', 'family@example.com', '', 'Email');
      post(delivered({ street: '100 Main St', unit: '4B' }));
      expect(g.mail).toHaveLength(1);
    });

    it('does not match a different unit, or the same street number in a different town', () => {
      addContact('100 Main St', '4B', 'Hillsborough', 'family@example.com', '', 'email');
      post(delivered({ unit: '4C' }));
      expect(notifiedCell()).toBe('No contact on file');
      post(delivered({ unit: '4B', city: 'Carrboro' }));
      expect(notifiedCell()).toBe('No contact on file');
      post(delivered({ unit: '4B', city: 'Hillsborough' }));
      expect(g.mail).toHaveLength(1);
    });

    it('treats TABLE’s "500." second-family mark as a different household from "500"', () => {
      addContact('500. S Greensboro St', '', '', 'second@example.com', '', 'email');
      post(delivered({ street: '500 South Greensboro St', unit: '' }));
      expect(notifiedCell()).toBe('No contact on file');
      post(delivered({ street: '500. South Greensboro St', unit: '' }));
      expect(g.mail.map((m) => m.to)).toEqual(['second@example.com']);
    });

    it('does not guess when two contacts match one address', () => {
      addContact('100 Main St', '4B', '', 'one@example.com', '', 'email');
      addContact('100 Main St', '4B', '', 'two@example.com', '', 'email');
      post(delivered());
      expect(notifiedCell()).toBe('Not told: more than one contact matches this address');
      expect(g.mail).toHaveLength(0);
    });

    it('tells a family at most once per day, whatever the phones send', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered());
      post(delivered()); // a second tap with a new id (or someone replaying a sheet's link)
      post(delivered());
      expect(g.mail).toHaveLength(1);
      expect(notifiedCell(2)).toMatch(/^Not told again/);
      expect(notifiedCell(3)).toMatch(/^Not told again/);
    });

    it('a different household is not held back by someone else’s cooldown', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      addContact('100 Main St', '5A', '', 'neighbor@example.com', '', 'email');
      post(delivered({ unit: '4B' }));
      post(delivered({ unit: '5A' }));
      expect(g.mail.map((m) => m.to)).toEqual(['family@example.com', 'neighbor@example.com']);
    });

    it('a phone that retries the same tap neither adds a row nor sends again, and still hears what happened', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      const ev = delivered();
      expect(post(ev)).toEqual({ ok: true, notified: 'email' });
      expect(post(ev)).toEqual({ ok: true, duplicate: true, notified: 'email' });
      expect(g.mail).toHaveLength(1);
      expect(g.rows).toHaveLength(2);
    });
  });

  describe('when something goes wrong, the delivery is still recorded', () => {
    it('keeps the tap when email fails, and says why', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      g.state.mailError = 'Service invoked too many times';
      const res = post(delivered());
      expect(res).toEqual({ ok: true, notified: 'error' });
      expect(g.rows).toHaveLength(2);
      expect(g.rows[1][10]).toBe('Delivered');
      expect(notifiedCell()).toBe('Email failed: Service invoked too many times');
    });

    it('stops at the daily email limit instead of erroring', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      g.state.mailQuota = 0;
      post(delivered());
      expect(notifiedCell()).toBe("Email failed: today's email limit was reached");
      expect(g.mail).toHaveLength(0);
    });

    it('does not email an address that is clearly wrong', () => {
      addContact('100 Main St', '4B', '', 'not an email', '', 'email');
      post(delivered());
      expect(notifiedCell()).toBe('Email failed: address looks wrong');
    });

    it('says so when the contact has nothing to send to', () => {
      addContact('100 Main St', '4B', '', '', '', 'email');
      post(delivered());
      expect(notifiedCell()).toBe('Not told: the contact has no email');
    });
  });

  describe('text messages (optional, through Twilio)', () => {
    const turnOnTwilio = () => {
      g.props.set('TWILIO_SID', 'ACtest');
      g.props.set('TWILIO_TOKEN', 'secret');
      g.props.set('TWILIO_FROM', '+19195550100');
    };

    it('texts when Twilio is set up and the family chose text', () => {
      turnOnTwilio();
      addContact('100 Main St', '4B', '', '', '(919) 555-0123', 'text');
      const res = post(delivered());
      expect(res).toEqual({ ok: true, notified: 'text' });
      expect(g.fetches).toHaveLength(1);
      const { url, opts } = g.fetches[0];
      expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/ACtest/Messages.json');
      expect(opts.headers.Authorization).toBe(`Basic ${Buffer.from('ACtest:secret').toString('base64')}`);
      expect(opts.payload.To).toBe('+19195550123');
      expect(opts.payload.From).toBe('+19195550100');
      expect(opts.payload.Body).toMatch(/^TABLE: your delivery arrived at .* today\. Reply STOP to stop these texts\.$/);
      expect(opts.payload.Body).not.toMatch(/Main|4B/);
      expect(g.mail).toHaveLength(0);
      expect(notifiedCell()).toBe('Text sent');
    });

    it('does both when the family chose both', () => {
      turnOnTwilio();
      addContact('100 Main St', '4B', '', 'family@example.com', '919-555-0123', 'both');
      expect(post(delivered()).notified).toBe('both');
      expect(g.mail).toHaveLength(1);
      expect(g.fetches).toHaveLength(1);
      expect(notifiedCell()).toBe('Email and Text sent');
    });

    it('says plainly that texting is not set up, and still sends the email for "both"', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '919-555-0123', 'both');
      const res = post(delivered());
      expect(g.fetches).toHaveLength(0);
      expect(g.mail).toHaveLength(1);
      expect(notifiedCell()).toBe('Email sent; Text failed: texting is not set up');
      expect(res.notified).toBe('email');
    });

    it('reports a Twilio error without losing the delivery', () => {
      turnOnTwilio();
      g.state.twilioStatus = 400;
      addContact('100 Main St', '4B', '', '', '9195550123', 'text');
      expect(post(delivered()).notified).toBe('error');
      expect(notifiedCell()).toBe('Text failed: Twilio said 400');
      expect(g.rows[1][10]).toBe('Delivered');
    });

    it('turns phone numbers into the international form, or refuses them', () => {
      const e164 = (v) => g.ctx.phoneE164_(v);
      expect(e164('(919) 555-0123')).toBe('+19195550123');
      expect(e164('919.555.0123')).toBe('+19195550123');
      expect(e164('1 919 555 0123')).toBe('+19195550123');
      expect(e164('+44 20 7946 0958')).toBe('+442079460958');
      expect(e164('555-0123')).toBe('');
      expect(e164('')).toBe('');
      expect(e164('call me')).toBe('');
    });
  });

  describe('photos from phones are not trusted', () => {
    it('does not message anyone for a photo that is not a JPEG, and does not keep it', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered({ photo: Buffer.from('<script>alert(1)</script>').toString('base64') }));
      expect(g.mail).toHaveLength(0);
      expect(g.rows[1][13]).toBe('');
      expect(g.rows[1][12]).toMatch(/not a JPEG/);
    });

    it('cannot write a formula into the sheet through the notified column or other cells', () => {
      addContact('100 Main St', '4B', '', 'family@example.com', '', 'email');
      post(delivered({ street: '=HYPERLINK("x")', unit: '4B' }));
      expect(g.rows[1][6]).toBe('\'=HYPERLINK("x")');
    });
  });
});

describe('addresses are matched the way the app matches them', () => {
  const g = fakeGoogle();
  const streets = [
    '400 Sycamore Ridge Ln', '400 sycamore ridge lane.', '112 N Churton St', '112 North Churton Street', 'Main Street North', '12 Court Street', '9 Oak Dr.',
    '500 S Greensboro St', '77 Eno Mill Rd', '1 Highway 54 West', '8 Rosemary St, ', '  300   Franklin   Street  ', '', '#5', '22 NW Cedar Ave',
  ];
  it.each(streets)('street %j', (s) => {
    expect(g.ctx.normStreet_(s)).toBe(normalizeStreet(s));
  });
  const units = ['4B', 'Apt 4B', 'apt. #04b', '#12', '0214', 'Unit 7', 'Suite 200', 'Lot 12', '', 'upstairs', ' 3 a '];
  it.each(units)('unit %j', (u) => {
    expect(g.ctx.normUnit_(u)).toBe(normalizeUnit(u));
  });
});
