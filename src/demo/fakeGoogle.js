// Demo only. Runs TABLE's real apps-script/Code.gs in the browser against small
// stand-ins for Google's services, so the demo behaves like a connected TABLE
// sheet without any Google account. Everything it "stores" is kept in this
// browser (see backend.js), and nothing here ever calls Google or Twilio.
//
// The stand-ins cover what Code.gs uses (Sheets, Drive, Mail, UrlFetch,
// Utilities, Lock, Content, Properties, Session). test/helpers/fakeGoogle.js is
// the Node version used by the unit tests.

/** Google's date patterns, only the ones Code.gs uses. */
export function formatDate(date, tz, fmt) {
  const d = date instanceof Date ? date : new Date(date);
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz || 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', weekday: 'long', hour12: true })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  const tokens = { yyyy: p.year, MM: p.month, dd: p.day, EEEE: p.weekday, h: p.hour, mm: p.minute, a: p.dayPeriod };
  return fmt.replace(/yyyy|MM|dd|EEEE|mm|h|a/g, (t) => tokens[t]);
}

/** An empty demo "Google account". Plain JSON, so it can be saved as is. */
export function emptyAccount() {
  return { props: {}, sheets: {}, files: {}, photos: {}, mail: [], texts: [], nextId: 1 };
}

const TZ = 'America/New_York';

/**
 * Google's services for one request, reading and writing `acc` (an account from
 * emptyAccount()). Photos go to acc.photos as base64, emails to acc.mail (with the photo's id), texts to acc.texts.
 */
export function services(acc) {
  const id = (prefix) => `${prefix}${String(acc.nextId++).padStart(6, '0')}demo`;

  function sheetOf(name) {
    const rows = acc.sheets[name];
    const cell = (r, c) => (rows[r - 1] || [])[c - 1] ?? '';
    return {
      getName: () => name,
      appendRow: (r) => rows.push([...r]),
      setFrozenRows() {},
      getLastRow: () => rows.length,
      getLastColumn: () => rows.reduce((n, r) => Math.max(n, r.length), 0),
      getDataRange: () => ({ getValues: () => rows.map((r) => [...r]) }),
      getRange: (row, col, numRows = 1, numCols = 1) => ({
        setFontWeight() {
          return this;
        },
        getValue: () => cell(row, col),
        setValue(v) {
          rows[row - 1] ||= [];
          rows[row - 1][col - 1] = v;
          return this;
        },
        getValues: () => Array.from({ length: numRows }, (_, i) => Array.from({ length: numCols }, (_, j) => cell(row + i, col + j))),
        createTextFinder: (text) => ({
          matchEntireCell: () => ({
            findNext: () => {
              for (let i = 0; i < numRows; i++) if (String(cell(row + i, col)) === text) return { getRow: () => row + i };
              return null;
            },
          }),
        }),
      }),
    };
  }

  function fileOf(fid) {
    const f = acc.files[fid];
    return {
      getId: () => fid,
      getUrl: () => `https://drive.google.com/file/d/${fid}/view`,
      getBlob: () => ({ getDataAsString: () => f.text ?? '' }),
      setContent: (c) => {
        f.text = String(c);
      },
    };
  }

  const saveBlob = (blob) => {
    const fid = id('photo');
    acc.files[fid] = { name: blob.name, type: blob.type };
    if (blob.bytes && blob.bytes.b64) acc.photos[fid] = blob.bytes.b64;
    blob.fid = fid; // so an email with this photo can point at it instead of copying it
    return fileOf(fid);
  };

  return {
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => acc.props[k] ?? null,
        setProperty: (k, v) => {
          acc.props[k] = String(v);
        },
        deleteProperty: (k) => {
          delete acc.props[k];
        },
      }),
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSpreadsheetTimeZone: () => TZ,
        getSheetByName: (n) => (acc.sheets[n] ? sheetOf(n) : null),
        insertSheet: (n) => {
          acc.sheets[n] = [];
          return sheetOf(n);
        },
      }),
    },
    DriveApp: {
      createFolder: () => {
        const fid = id('folder');
        return { getId: () => fid, createFile: saveBlob };
      },
      getFolderById: (fid) => ({ getId: () => fid, createFile: saveBlob }),
      createFile: (name, content) => {
        const fid = id('file');
        acc.files[fid] = { name, text: String(content) };
        return fileOf(fid);
      },
      getFileById: (fid) => {
        if (!acc.files[fid]) throw new Error('File not found');
        return fileOf(fid);
      },
    },
    MailApp: {
      getRemainingDailyQuota: () => 100 - acc.mail.filter((m) => Date.now() - Date.parse(m.at) < 86400000).length,
      sendEmail: (opts) => {
        const photo = opts.inlineImages?.photo;
        acc.mail.push({
          at: new Date().toISOString(),
          to: opts.to,
          subject: opts.subject,
          body: opts.body,
          htmlBody: opts.htmlBody || '',
          name: opts.name || '',
          photo: photo?.fid || '',
        });
      },
    },
    UrlFetchApp: {
      // Only Twilio texts go through here. The demo never sends one: it records what would have been sent.
      fetch: (url, opts) => {
        acc.texts.push({ at: new Date().toISOString(), to: opts?.payload?.To || '', body: opts?.payload?.Body || '' });
        return { getResponseCode: () => 201 };
      },
    },
    Session: { getScriptTimeZone: () => TZ },
    Utilities: {
      getUuid: () => 'demo0000-0000-4000-8000-' + String(Date.now()).slice(-12).padStart(12, '0'),
      // Photos stay base64 (they are only saved and shown), wrapped so Drive and Mail can tell them apart.
      base64Decode: (s) => ({ b64: String(s) }),
      base64Encode: (s) => btoa(unescape(encodeURIComponent(String(s)))),
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
      formatDate,
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: {
      MimeType: { JSON: 'json' },
      createTextOutput: (t) => ({
        text: t,
        setMimeType() {
          return this;
        },
      }),
    },
    Logger: { log() {} },
  };
}

const GLOBALS = ['PropertiesService', 'SpreadsheetApp', 'DriveApp', 'MailApp', 'UrlFetchApp', 'Session', 'Utilities', 'LockService', 'ContentService', 'Logger'];

/**
 * Load Code.gs once. Returns run(acc, fnName, ...args): calls one of the script's
 * functions with Google's services pointed at that account.
 */
export function loadScript(source) {
  // The script's top-level functions are global in Apps Script; here they live in this closure.
  // eslint-disable-next-line no-new-func
  const factory = new Function(...GLOBALS, `${source}\n;return { doPost: doPost, doGet: doGet, setup: setup };`);
  return (acc, fn, ...args) => {
    const g = services(acc);
    const script = factory(...GLOBALS.map((k) => g[k]));
    return script[fn](...args);
  };
}
