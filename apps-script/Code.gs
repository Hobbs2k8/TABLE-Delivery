/**
 * TABLE Route Sheets: driver check-ins, delivery messages and shared building pins.
 *
 * Runs in TABLE's own Google account, attached to a Google Sheet TABLE owns.
 * Everything it stores stays in that account:
 *   - "Deliveries" tab: one row per driver tap (start, delivered, problem, photo, finish)
 *   - "Contacts" tab: families who asked to be told when their delivery arrives (typed by TABLE staff, never by the app)
 *   - "TABLE delivery photos" Drive folder: photos drivers take (private to TABLE)
 *   - "TABLE shared places.json" Drive file: apartment complexes, house pins and
 *     the address list (street, town, unit; no names), so every coordinator
 *     computer sees the same buildings and knows which addresses are new
 *
 * The app's Live view reads this week's taps back (action "progress") to show
 * each route's progress. That read never touches the Contacts tab.
 *
 * Telling a household: when a driver marks a stop delivered WITH a photo, and that
 * street + unit is on the Contacts tab with "Notify by" filled in, this script
 * emails (free) and/or texts (needs a Twilio account, see docs/DRIVER-APP.md) the
 * family a fixed message with the photo. Contact details never leave this Google
 * account: not the driver's phone, not the app, not GitHub.
 *
 * Setup: docs/CHECKIN-SETUP.md. In short: paste this file into
 * Extensions → Apps Script, run setup() once, deploy as a web app
 * (Execute as: Me, Who has access: Anyone), and paste the web app URL and the
 * key that setup() prints into the app's Settings.
 *
 * Requests must carry the key. Without it nothing is read or written.
 *
 * Optional Script properties (Project Settings → Script properties):
 *   ORG_NAME       how messages sign off (default "TABLE")
 *   CONTACT_LINE   what a family should do if the delivery isn't there, e.g. "Call us at 919-555-0100."
 *   REPLY_TO       address replies to the email go to
 *   TWILIO_SID, TWILIO_TOKEN, TWILIO_FROM   turn on text messages (TWILIO_FROM like +19195550100)
 */

var DELIVERY_SHEET = 'Deliveries';
var CONTACT_SHEET = 'Contacts';
var PHOTO_FOLDER = 'TABLE delivery photos';
var PLACES_FILE = 'TABLE shared places.json';
var HEADERS = ['Received', 'Tapped at', 'Week of', 'Day', 'Route', 'Stop #', 'Street', 'Apt', 'Building', 'Bags', 'What', 'Problem', 'Note', 'Photo', 'Phone ID', 'Event ID', 'Family notified'];
var EVENT_ID_COL = 16; // Event ID stays where it was, so sheets made by older versions keep working
var NOTIFIED_COL = 17;
var CONTACT_HEADERS = ['Street', 'Unit', 'Town', 'Email', 'Mobile phone', 'Notify by (email, text or both)'];
var EVENT_TYPES = ['start', 'delivered', 'problem', 'photo', 'finish'];
var WHAT = { start: 'Started route', delivered: 'Delivered', problem: 'Problem', photo: 'Photo', finish: 'Finished route' };
var MAX_PHOTO_CHARS = 4000000; // about 3 MB of picture; the app sends about 200 KB
var NOTIFY_COOLDOWN_HOURS = 24; // one message per address per day, whatever a phone sends
var RECENT_ROWS = 1500; // how far back the cooldown looks
var PROGRESS_ROWS = 3000; // how far back the live dashboard looks (a busy week is a few hundred taps)

/** Run once from the Apps Script editor. Creates the key, tabs, folder and file, and prints the key. */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var key = props.getProperty('KEY');
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '').slice(0, 24);
    props.setProperty('KEY', key);
  }
  deliverySheet_();
  contactsSheet_();
  photoFolder_();
  placesFile_();
  Logger.log('Setup done. Paste this key into the app (Print & send → Settings → Driver check-in): ' + key);
  return key;
}

/** Makes a new key. Old route sheets stop working, so print new ones after. */
function newKey() {
  PropertiesService.getScriptProperties().deleteProperty('KEY');
  return setup();
}

function doGet() {
  return json_({ ok: true, app: 'table-route-sheets', ready: !!PropertiesService.getScriptProperties().getProperty('KEY') });
}

function doPost(e) {
  var body;
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: 'bad request' });
  }
  var key = PropertiesService.getScriptProperties().getProperty('KEY');
  if (!key || body.key !== key) return json_({ ok: false, error: 'bad key' });

  // Reads never wait for the lock, so a dashboard asking for progress can't hold up a driver's tap.
  if (body.action === 'ping') return json_({ ok: true });
  if (body.action === 'progress') return json_(progress_(body));

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (body.action === 'checkin') return json_(checkin_(body.event));
    if (body.action === 'sync') return json_(sync_(body));
    return json_({ ok: false, error: 'unknown action' });
  } finally {
    lock.releaseLock();
  }
}

// ---------- check-ins ----------

function checkin_(ev) {
  if (!ev || typeof ev.id !== 'string' || EVENT_TYPES.indexOf(ev.type) < 0) return { ok: false, error: 'bad event' };
  var sheet = deliverySheet_();
  // Phones retry when they lose signal, so the same tap can arrive twice. Keep the first.
  var seen = sheet.getRange(1, EVENT_ID_COL, Math.max(sheet.getLastRow(), 1), 1).createTextFinder(ev.id).matchEntireCell(true).findNext();
  if (seen) {
    // Say again what happened the first time, so the driver's phone still learns whether the family was told.
    var before = typeof seen.getRow === 'function' ? sheet.getRange(seen.getRow(), NOTIFIED_COL).getValue() : '';
    var again = { ok: true, duplicate: true };
    if (answerOf_(before)) again.notified = answerOf_(before);
    return again;
  }

  var photoUrl = '';
  var blob = null;
  if (ev.photo && (ev.type === 'photo' || ev.type === 'delivered')) {
    if (String(ev.photo).length > MAX_PHOTO_CHARS) {
      ev.note = (ev.note ? ev.note + ' ' : '') + '(photo was too large and was not saved)';
    } else if (!isJpeg_(ev.photo)) {
      ev.note = (ev.note ? ev.note + ' ' : '') + '(photo was not a JPEG and was not saved)';
    } else {
      var name = [ev.week, ev.day, ev.route, 'stop ' + ev.stop, ev.at].join(' ').replace(/[\\/:*?"<>|]/g, '-') + '.jpg';
      blob = Utilities.newBlob(Utilities.base64Decode(String(ev.photo)), 'image/jpeg', name);
      photoUrl = photoFolder_().createFile(blob).getUrl();
    }
  }
  // The tap is saved first, so it is never lost if telling the family fails.
  sheet.appendRow([
    new Date(),
    text_(ev.at),
    text_(ev.week),
    text_(ev.day),
    text_(ev.route),
    text_(ev.stop),
    text_(ev.street),
    text_(ev.unit),
    text_(ev.building),
    text_(ev.bags),
    WHAT[ev.type],
    text_(ev.reason),
    text_(ev.note),
    photoUrl,
    text_(ev.device),
    ev.id,
    '',
  ]);

  var notified = '';
  if (ev.type === 'delivered' && blob) {
    var note;
    try {
      note = notifyHousehold_(ev, blob, sheet);
    } catch (err) {
      note = 'Failed: ' + String((err && err.message) || err).slice(0, 150);
    }
    sheet.getRange(sheet.getLastRow(), NOTIFIED_COL).setValue(text_(note));
    notified = answerOf_(note);
  }
  return notified ? { ok: true, notified: notified } : { ok: true };
}

// Store as plain text, and never let a cell start like a formula.
function text_(v) {
  var s = v == null ? '' : String(v).slice(0, 500);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

// ---------- telling the household ----------

/**
 * Looks the delivery's street + unit up on the Contacts tab and, if that family asked to be told,
 * sends the message. Returns the words for the "Family notified" column.
 */
function notifyHousehold_(ev, blob, sheet) {
  var matches = findContacts_(ev.street, ev.unit, ev.city);
  if (!matches.length) return 'No contact on file';
  if (matches.length > 1) return 'Not told: more than one contact matches this address';
  var c = matches[0];
  var mode = notifyMode_(c.notifyBy);
  if (!mode) return 'Not asked to be told';
  if (toldRecently_(sheet, ev)) return 'Not told again: already told in the last ' + NOTIFY_COOLDOWN_HOURS + ' hours';

  var when = whenOf_(ev.at);
  var done = [];
  var problems = [];
  if ((mode === 'email' || mode === 'both') && c.email) {
    var r = sendEmail_(c.email, when, blob);
    (r === 'ok' ? done : problems).push(r === 'ok' ? 'Email' : 'Email failed: ' + r);
  }
  if ((mode === 'text' || mode === 'both') && c.phone) {
    var t = sendText_(c.phone, when);
    (t === 'ok' ? done : problems).push(t === 'ok' ? 'Text' : 'Text failed: ' + t);
  }
  if (!done.length && !problems.length) return 'Not told: the contact has no ' + (mode === 'text' ? 'phone' : mode === 'email' ? 'email' : 'email or phone');
  var sent = done.length ? done.join(' and ') + ' sent' : '';
  return [sent].concat(problems).filter(String).join('; ');
}

/** What the driver's phone is told: 'email', 'text', 'both', 'error' or 'none'. */
function answerOf_(note) {
  var n = String(note || '');
  if (/^Email and Text sent/i.test(n) || /^Text and Email sent/i.test(n)) return 'both';
  if (/^Email sent/i.test(n)) return 'email';
  if (/^Text sent/i.test(n)) return 'text';
  if (/failed/i.test(n)) return 'error';
  return n ? 'none' : '';
}

function notifyMode_(value) {
  var t = String(value || '').toLowerCase();
  var email = /e-?mail/.test(t);
  var text = /text|sms/.test(t);
  if (/\bboth\b/.test(t) || (email && text)) return 'both';
  if (email) return 'email';
  if (text) return 'text';
  return '';
}

/** Rows on the Contacts tab for this street + unit (and town, when the row names one). */
function findContacts_(street, unit, town) {
  var sheet = contactsSheet_();
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0].map(function (h) { return String(h).toLowerCase(); });
  var col = function (word) {
    for (var i = 0; i < head.length; i++) if (head[i].indexOf(word) >= 0) return i;
    return -1;
  };
  var cs = col('street'), cu = col('unit'), ct = col('town'), ce = col('email'), cp = col('phone'), cn = col('notify');
  if (cs < 0) return [];
  var wantStreet = streetKey_(street);
  var wantUnit = normUnit_(unit);
  var wantTown = String(town || '').toLowerCase().replace(/\s+/g, ' ').trim();
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!wantStreet || streetKey_(row[cs]) !== wantStreet) continue;
    if (normUnit_(cu < 0 ? '' : row[cu]) !== wantUnit) continue;
    var rowTown = ct < 0 ? '' : String(row[ct] || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (rowTown && wantTown && rowTown !== wantTown) continue;
    out.push({ email: ce < 0 ? '' : String(row[ce] || '').trim(), phone: cp < 0 ? '' : String(row[cp] || '').trim(), notifyBy: cn < 0 ? '' : row[cn] });
  }
  return out;
}

/**
 * Has this address already been told within the cooldown? Looks at recent rows only.
 * This is what limits harm if a printed sheet's key gets out: at most one message per address per day.
 */
function toldRecently_(sheet, ev) {
  var last = sheet.getLastRow();
  if (last < 2) return false;
  var first = Math.max(2, last - RECENT_ROWS + 1);
  var rows = sheet.getRange(first, 1, last - first + 1, NOTIFIED_COL).getValues();
  var wantStreet = streetKey_(ev.street);
  var wantUnit = normUnit_(ev.unit);
  var since = Date.now() - NOTIFY_COOLDOWN_HOURS * 3600 * 1000;
  for (var i = rows.length - 1; i >= 0; i--) {
    var row = rows[i];
    var received = row[0] instanceof Date ? row[0].getTime() : Date.parse(row[0]);
    if (!(received >= since)) continue;
    if (/ sent/i.test(String(row[NOTIFIED_COL - 1] || '')) && streetKey_(row[6]) === wantStreet && normUnit_(row[7]) === wantUnit) return true;
  }
  return false;
}

/** The time on the driver's phone when tapped, unless it is missing, in the future, or more than 2 days old. */
function whenOf_(iso) {
  var t = Date.parse(iso);
  var now = Date.now();
  return new Date(t && t <= now + 5 * 60000 && t >= now - 2 * 86400000 ? t : now);
}

function whenText_(when) {
  var tz = Session.getScriptTimeZone();
  var time = Utilities.formatDate(when, tz, 'h:mm a');
  var sameDay = Utilities.formatDate(when, tz, 'yyyy-MM-dd') === Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  return sameDay ? time + ' today' : time + ' on ' + Utilities.formatDate(when, tz, 'EEEE');
}

function sendEmail_(to, when, blob) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return 'address looks wrong';
  if (MailApp.getRemainingDailyQuota() < 1) return "today's email limit was reached";
  var props = PropertiesService.getScriptProperties();
  var org = props.getProperty('ORG_NAME') || 'TABLE';
  var contact = props.getProperty('CONTACT_LINE') || '';
  var at = whenText_(when);
  var plain = 'Hello,\n\nYour ' + org + ' food delivery arrived at ' + at + '. The photo shows where it was left.\n\n' + (contact ? "If you can't find it: " + contact + '\n\n' : '') +
    'You are getting this because you asked ' + org + ' to tell you when deliveries arrive. To stop these messages, tell ' + org + '.';
  var html = '<p>Hello,</p><p>Your ' + esc_(org) + ' food delivery arrived at <b>' + esc_(at) + '</b>. The photo shows where it was left.</p>' +
    '<p><img src="cid:photo" alt="Photo of your delivery" style="max-width:100%;height:auto;border-radius:6px"></p>' +
    (contact ? '<p>If you can\'t find it: ' + esc_(contact) + '</p>' : '') +
    '<p style="color:#666;font-size:12px">You are getting this because you asked ' + esc_(org) + ' to tell you when deliveries arrive. To stop these messages, tell ' + esc_(org) + '.</p>';
  var opts = { to: to, subject: 'Your ' + org + ' delivery has arrived', body: plain, htmlBody: html, name: org, inlineImages: { photo: blob } };
  var replyTo = props.getProperty('REPLY_TO');
  if (replyTo) opts.replyTo = replyTo;
  try {
    MailApp.sendEmail(opts);
    return 'ok';
  } catch (err) {
    return String((err && err.message) || err).slice(0, 100);
  }
}

/** Text through Twilio, only when TWILIO_SID, TWILIO_TOKEN and TWILIO_FROM are set. The photo is not sent (it would need a public link). */
function sendText_(phone, when) {
  var props = PropertiesService.getScriptProperties();
  var sid = props.getProperty('TWILIO_SID');
  var token = props.getProperty('TWILIO_TOKEN');
  var from = props.getProperty('TWILIO_FROM');
  if (!sid || !token || !from) return 'texting is not set up';
  var to = phoneE164_(phone);
  if (!to) return 'phone number looks wrong';
  var org = props.getProperty('ORG_NAME') || 'TABLE';
  var contact = props.getProperty('CONTACT_LINE') || '';
  var body = org + ': your delivery arrived at ' + whenText_(when) + '.' + (contact ? ' ' + contact : '') + ' Reply STOP to stop these texts.';
  try {
    var res = UrlFetchApp.fetch('https://api.twilio.com/2010-04-01/Accounts/' + encodeURIComponent(sid) + '/Messages.json', {
      method: 'post',
      headers: { Authorization: 'Basic ' + Utilities.base64Encode(sid + ':' + token) },
      payload: { To: to, From: from, Body: body },
      muteHttpExceptions: true,
    });
    var code = res.getResponseCode();
    return code >= 200 && code < 300 ? 'ok' : 'Twilio said ' + code;
  } catch (err) {
    return String((err && err.message) || err).slice(0, 100);
  }
}

/** "(919) 555-0100" → "+19195550100". Empty when it isn't a phone number. */
function phoneE164_(raw) {
  var s = String(raw || '').trim();
  var digits = s.replace(/\D/g, '');
  if (s.charAt(0) === '+') return digits.length >= 8 && digits.length <= 15 ? '+' + digits : '';
  if (digits.length === 10) return '+1' + digits;
  if (digits.length === 11 && digits.charAt(0) === '1') return '+' + digits;
  return '';
}

function isJpeg_(base64) {
  return /^\/9j\//.test(String(base64 || '')); // a JPEG always starts FF D8 FF
}

function esc_(v) {
  return String(v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
}

// How the app writes an address (src/lib/address.js normalizeStreet and normalizeUnit), so the same
// household matches whether TABLE's list or the Contacts tab spelled it. test/appsScript.test.js checks they agree.
var SUFFIXES_ = { STREET: 'ST', ST: 'ST', ROAD: 'RD', RD: 'RD', LANE: 'LN', LN: 'LN', DRIVE: 'DR', DR: 'DR', AVENUE: 'AVE', AVE: 'AVE', AV: 'AVE', COURT: 'CT', CT: 'CT', CIRCLE: 'CIR', CIR: 'CIR', BOULEVARD: 'BLVD', BLVD: 'BLVD', PLACE: 'PL', PL: 'PL', TERRACE: 'TER', TER: 'TER', PARKWAY: 'PKWY', PKWY: 'PKWY', HIGHWAY: 'HWY', HWY: 'HWY', TRAIL: 'TRL', TRL: 'TRL', WAY: 'WAY', SQUARE: 'SQ', SQ: 'SQ', LOOP: 'LOOP', EXTENSION: 'EXT', EXT: 'EXT', CROSSING: 'XING', XING: 'XING' };
var DIRECTIONS_ = { NORTH: 'N', SOUTH: 'S', EAST: 'E', WEST: 'W', NORTHEAST: 'NE', NORTHWEST: 'NW', SOUTHEAST: 'SE', SOUTHWEST: 'SW' };
var DIRECTION_VALUES_ = ['N', 'S', 'E', 'W', 'NE', 'NW', 'SE', 'SW'];

function normStreet_(street) {
  var words = String(street == null ? '' : street).toUpperCase().replace(/[.,#]/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(function (w) { return w; });
  var last = words.length - 1;
  return words.map(function (w, i) {
    if (DIRECTIONS_[w]) return DIRECTIONS_[w];
    var after = DIRECTIONS_[words[last]] || words[last];
    var dirAfter = i === last - 1 && DIRECTION_VALUES_.indexOf(after) >= 0;
    if (i > 0 && SUFFIXES_[w] && (i === last || dirAfter)) return SUFFIXES_[w];
    return w;
  }).join(' ');
}

/** TABLE marks a second family at one address with a period after the house number ("500. South St"): they are different households. */
function streetKey_(street) {
  var m = String(street == null ? '' : street).match(/^\s*\d+[A-Za-z]?(\.+)\s/);
  return normStreet_(street) + (m ? '#' + m[1].length : '');
}

function normUnit_(unit) {
  var u = String(unit == null ? '' : unit).toUpperCase().trim();
  u = u.replace(/^(?:APT|APARTMENT|UNIT|STE|SUITE|RM|ROOM|LOT|SITE|TRLR|TRAILER|SPC|SPACE)\.?\s*/, '');
  u = u.replace(/^#\s*/, '').replace(/\s+/g, '').replace(/[.,]/g, '');
  return u.replace(/^0+(?=\d)/, '');
}

// ---------- live progress (read only) ----------

/**
 * This week's taps for the app's Live view: body.week ('2026-12-07', the Monday the
 * driver app labels taps with) and optionally body.day ('Tuesday').
 * Reads only the Deliveries tab, and only its last PROGRESS_ROWS rows. Never the Contacts tab,
 * and never writes: it does not even add a missing tab or heading. Takes no lock (see doPost).
 */
function progress_(body) {
  var week = String(body.week || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) return { ok: false, error: 'bad week' };
  var day = String(body.day || '').trim().toLowerCase();
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(DELIVERY_SHEET);
  var out = { ok: true, week: week, day: body.day ? String(body.day) : '', taps: [], scanned: 0, truncated: false, now: new Date().toISOString() };
  if (!sheet) return out;
  var last = sheet.getLastRow();
  if (last < 2) return out;
  var first = Math.max(2, last - PROGRESS_ROWS + 1);
  // Sheets made before "Family notified" existed have 16 columns; read what is there.
  var width = Math.min(NOTIFIED_COL, typeof sheet.getLastColumn === 'function' ? Math.max(sheet.getLastColumn(), EVENT_ID_COL) : NOTIFIED_COL);
  var rows = sheet.getRange(first, 1, last - first + 1, width).getValues();
  out.scanned = rows.length;
  var tz = sheetTimeZone_();
  for (var i = 0; i < rows.length; i++) {
    var r = rows[i];
    if (dayText_(r[2], tz) !== week) continue;
    if (day && cellText_(r[3], tz).toLowerCase() !== day) continue;
    var note = width >= NOTIFIED_COL ? cellText_(r[NOTIFIED_COL - 1], tz) : '';
    out.taps.push({
      received: timeText_(r[0]),
      at: timeText_(r[1]),
      week: week,
      day: cellText_(r[3], tz),
      route: cellText_(r[4], tz),
      stop: cellText_(r[5], tz),
      street: cellText_(r[6], tz),
      unit: cellText_(r[7], tz),
      building: cellText_(r[8], tz),
      bags: cellText_(r[9], tz),
      type: typeOf_(r[10]),
      what: cellText_(r[10], tz),
      problem: cellText_(r[11], tz),
      note: cellText_(r[12], tz),
      photo: photoId_(r[13]),
      hasPhoto: !!r[13],
      device: cellText_(r[14], tz),
      id: cellText_(r[15], tz),
      notified: answerOf_(note),
      notifiedText: scrub_(note),
    });
  }
  // The oldest row read is still this week: older taps of this week may be further up.
  out.truncated = first > 2 && rows.length > 0 && dayText_(rows[0][2], tz) === week;
  return out;
}

function sheetTimeZone_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return (ss && typeof ss.getSpreadsheetTimeZone === 'function' && ss.getSpreadsheetTimeZone()) || Session.getScriptTimeZone();
}

// Sheets turns some typed text into numbers or dates ("2026-12-07", "101"). Read them back as the app wrote them.
function cellText_(v, tz) {
  if (isDate_(v)) return Utilities.formatDate(v, tz, 'yyyy-MM-dd');
  var s = v == null ? '' : String(v);
  return s.charAt(0) === "'" ? s.slice(1) : s;
}

function dayText_(v, tz) {
  return cellText_(v, tz).slice(0, 10);
}

function timeText_(v) {
  if (isDate_(v)) return isNaN(v.getTime()) ? '' : v.toISOString();
  return cellText_(v, '');
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]';
}

function typeOf_(what) {
  var w = String(what || '');
  for (var k in WHAT) if (WHAT[k] === w) return k;
  return '';
}

/** The Drive file id from a photo link the script saved. Nothing else from that cell. */
function photoId_(url) {
  var m = String(url || '').match(/(?:\/d\/|[?&]id=)([\w-]{10,})/);
  return m ? m[1] : '';
}

/** "Family notified" can carry an error from Google or Twilio: keep anything that looks like an address or number out. */
function scrub_(note) {
  return String(note || '')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\+?\d[\d\s().-]{6,}\d/g, '[number]')
    .slice(0, 200);
}

// ---------- shared complexes and pins ----------

/**
 * body.complexes / body.pins / body.addresses: the coordinator's records. For each id the most
 * recently saved version wins (deleted ones are kept as { id, deleted: true }
 * so a delete reaches every computer). Returns everything stored.
 */
function sync_(body) {
  var file = placesFile_();
  var data;
  try {
    data = JSON.parse(file.getBlob().getDataAsString() || '{}');
  } catch (err) {
    data = {};
  }
  var out = {};
  ['complexes', 'pins', 'addresses'].forEach(function (name) {
    var byId = {};
    (data[name] || []).forEach(function (r) { byId[r.id] = r; });
    (Array.isArray(body[name]) ? body[name] : []).forEach(function (r) {
      if (!r || typeof r.id !== 'string') return;
      var cur = byId[r.id];
      if (!cur || String(r.updatedAt || '') > String(cur.updatedAt || '')) byId[r.id] = r;
    });
    out[name] = Object.keys(byId).map(function (id) { return byId[id]; });
  });
  file.setContent(JSON.stringify({ kind: 'table-route-sheets-shared', savedAt: new Date().toISOString(), complexes: out.complexes, pins: out.pins, addresses: out.addresses }));
  return { ok: true, complexes: out.complexes, pins: out.pins, addresses: out.addresses };
}

// ---------- helpers ----------

function deliverySheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(DELIVERY_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(DELIVERY_SHEET);
    sheet.appendRow(HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, HEADERS.length).setFontWeight('bold');
  } else if (!sheet.getRange(1, NOTIFIED_COL).getValue()) {
    // A sheet made by an older version: add the new column's heading.
    sheet.getRange(1, NOTIFIED_COL).setValue(HEADERS[NOTIFIED_COL - 1]).setFontWeight('bold');
  }
  return sheet;
}

/** The Contacts tab. Only TABLE staff type here; the app never reads or writes it. */
function contactsSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(CONTACT_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(CONTACT_SHEET);
    sheet.appendRow(CONTACT_HEADERS);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, CONTACT_HEADERS.length).setFontWeight('bold');
  }
  return sheet;
}

function photoFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (err) { /* deleted: make a new one */ }
  }
  var folder = DriveApp.createFolder(PHOTO_FOLDER);
  props.setProperty('PHOTO_FOLDER_ID', folder.getId());
  return folder;
}

function placesFile_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PLACES_FILE_ID');
  if (id) {
    try { return DriveApp.getFileById(id); } catch (err) { /* deleted: make a new one */ }
  }
  var file = DriveApp.createFile(PLACES_FILE, JSON.stringify({ kind: 'table-route-sheets-shared', complexes: [], pins: [] }), 'application/json');
  props.setProperty('PLACES_FILE_ID', file.getId());
  return file;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
