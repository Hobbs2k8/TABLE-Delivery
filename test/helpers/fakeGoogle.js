// Runs apps-script/Code.gs in Node with small fakes of Google's services.
// Enough of Sheets, Drive, Mail, UrlFetch and Utilities for the script's own logic to be tested.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync('apps-script/Code.gs', 'utf8');

function makeSheet(name) {
  const rows = [];
  const cell = (r, c) => (rows[r - 1] || [])[c - 1] ?? '';
  const sheet = {
    name,
    rows,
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
        (rows[row - 1] ||= [])[col - 1] = v;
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
  return sheet;
}

// Google's date patterns, only the ones Code.gs uses.
function formatDate(date, tz, fmt) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', weekday: 'long', hour12: true }).formatToParts(date).map((x) => [x.type, x.value]),
  );
  const tokens = { yyyy: p.year, MM: p.month, dd: p.day, EEEE: p.weekday, h: p.hour, mm: p.minute, a: p.dayPeriod };
  return fmt.replace(/yyyy|MM|dd|EEEE|mm|h|a/g, (t) => tokens[t]);
}

export function fakeGoogle() {
  const props = new Map();
  const files = new Map();
  const sheets = new Map();
  const mail = [];
  const fetches = [];
  const state = { mailQuota: 100, mailError: null, twilioStatus: 201 };
  let nextId = 1;
  const makeFile = (name, content) => {
    const id = `f${nextId++}`;
    const f = { id, name, content, getId: () => id, getUrl: () => `https://drive.example/${id}`, getBlob: () => ({ getDataAsString: () => f.content }), setContent: (c) => (f.content = c) };
    files.set(id, f);
    return f;
  };
  const ctx = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), deleteProperty: (k) => props.delete(k) }) },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSpreadsheetTimeZone: () => 'America/New_York',
        getSheetByName: (n) => sheets.get(n) || null,
        insertSheet: (n) => {
          const s = makeSheet(n);
          sheets.set(n, s);
          return s;
        },
      }),
    },
    DriveApp: {
      createFolder: () => {
        const id = `d${nextId++}`;
        return { getId: () => id, createFile: (blob) => makeFile(blob.name, blob.bytes) };
      },
      getFolderById: (id) => ({ createFile: (blob) => makeFile(blob.name, blob.bytes), getId: () => id }),
      createFile: (name, content) => makeFile(name, content),
      getFileById: (id) => {
        if (!files.has(id)) throw new Error('gone');
        return files.get(id);
      },
    },
    MailApp: {
      getRemainingDailyQuota: () => state.mailQuota,
      sendEmail: (opts) => {
        if (state.mailError) throw new Error(state.mailError);
        mail.push(opts);
      },
    },
    UrlFetchApp: {
      fetch: (url, opts) => {
        fetches.push({ url, opts });
        return { getResponseCode: () => state.twilioStatus };
      },
    },
    Session: { getScriptTimeZone: () => 'America/New_York' },
    Utilities: {
      getUuid: () => '1234abcd-0000-4000-8000-0000feedbeef',
      base64Decode: (s) => Buffer.from(s, 'base64'),
      base64Encode: (s) => Buffer.from(s).toString('base64'),
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
      formatDate,
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: (t) => ({ text: t, setMimeType() { return this; } }) },
    Logger: { log() {} },
  };
  vm.createContext(ctx);
  vm.runInContext(source, ctx);
  const post = (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).text);
  return {
    ctx,
    files,
    props,
    post,
    mail,
    fetches,
    state,
    sheets,
    /** The Deliveries tab's rows (header first). */
    get rows() {
      return sheets.get('Deliveries')?.rows ?? [];
    },
    /** The Contacts tab's rows (header first). Push rows to add contacts, as TABLE staff would. */
    get contacts() {
      return sheets.get('Contacts')?.rows ?? [];
    },
  };
}
