// Demo build only (npm run build:demo). Turns the coordinator app into a demo
// anyone can try: a made-up week, drivers and families; a pretend TABLE Google
// sheet in this browser (backend.js) so check-ins, photos, family emails and the
// Live map all work; a delivery-day simulator; the driver app in a phone frame;
// notes for the team; and the guided tour (tours.js).

import '../styles/tour.css';
import './demo.css';
import { state, saveDrivers, recompute } from '../state.js';
import { newDriver } from '../lib/drivers.js';
import { readRouteFile } from '../lib/parse.js';
import { detectColumns, headerSignature } from '../lib/columns.js';
import { decodePayload, stopsFromPayload, makeEvent, PROBLEM_REASONS } from '../lib/checkin.js';
import { getSetting, setSetting, DB_NAME } from '../store/db.js';
import * as local from '../store/local.js';
import { loadFile } from '../ui/fileLoad.js';
import { checkinLink } from '../ui/sheet.js';
import { html, raw, el, mount, openModal, toast, copyText, plural } from '../ui/dom.js';
import { runTour } from '../ui/tour.js';
import { DEMO_URL, DEMO_KEY, installFetch, freshAccount, loadAccount, saveAccount } from './backend.js';
import { samplePhotoBase64, samplePhotoFile } from './photos.js';
import { CHAPTERS } from './tours.js';

const SEEDED = 'demoSeeded'; // in the demo's own local storage keys
const DONE = 'demoToursDone';
const NOTES = 'table-demo-notes'; // outside the app's keys, so "Reset demo" keeps people's notes
const SAMPLE = 'sample-week.csv';

let app = null;
const demo = { tour: null, chapter: '', step: '' };

// ---------- photos as local links ----------

const blobUrls = new Map();
/** A demo photo as a blob: link (new tabs can open those, unlike data: links). */
function photoUrl(id) {
  if (!id) return '';
  if (blobUrls.has(id)) return blobUrls.get(id);
  const b64 = loadAccount().photos[id];
  if (!b64) return '';
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  blobUrls.set(id, url);
  return url;
}

export function beforeStart() {
  installFetch();
  globalThis.tableDemo = { photoUrl, samplePhotoFile };
  document.body.classList.add('demo');
}

export async function afterStart(a) {
  app = a;
  mountBar();
  if (!local.load(SEEDED, false) || !state.baseStops.length) {
    await seed();
    local.save(SEEDED, new Date().toISOString());
    welcome();
  }
  // Another tab (the driver app in a new tab) can change the pretend sheet: keep the counts fresh.
  window.addEventListener('storage', (e) => e.key === 'table-demo.v1.google' && refreshBar());
}

// ---------- made-up week ----------

const DRIVERS = [
  { name: 'Ana Rivera', phone: '919-555-0141', usualRoutes: ['01'], notes: 'Prefers mornings' },
  { name: 'Ben Okafor', phone: '919-555-0142', usualRoutes: ['02'] },
  { name: 'Cam Nguyen', phone: '919-555-0143', usualRoutes: ['03'], notes: 'Has a van' },
  { name: 'Dee Morales', phone: '919-555-0144', usualRoutes: [] },
];

async function seed() {
  app.setStatus?.('Setting up the demo…');
  saveAccount(freshAccount());
  state.drivers = DRIVERS.map((d, i) => ({ ...newDriver(d.name, `demo-driver-${i + 1}`), phone: d.phone, notes: d.notes || '', usualRoutes: d.usualRoutes }));
  saveDrivers();
  await app.setCheckin({ url: DEMO_URL, key: DEMO_KEY });

  const res = await fetch(`${import.meta.env.BASE_URL}${SAMPLE}`);
  const file = new File([await res.blob()], SAMPLE);
  // Remember the sample's columns, so the demo opens on the week instead of "Match columns".
  const read = await readRouteFile(file);
  const mappings = (await getSetting('mappings', {}).catch(() => ({}))) || {};
  mappings[headerSignature(read.headers)] = read.mapping || detectColumns(read.headers);
  await setSetting('mappings', mappings).catch(() => {});
  await loadFile(file, app);

  // A few households "asked TABLE to be told", so the demo can show the emails and texts they would get.
  const acc = loadAccount();
  let n = 0;
  for (const r of state.routes) {
    r.stops
      .filter((_, i) => i === 0 || i === 2)
      .forEach((s, i) => {
        n++;
        acc.sheets.Contacts.push([s.street, s.unit || '', s.city || '', `family${n}@example.org`, `919-555-01${String(50 + n).padStart(2, '0')}`, i === 0 ? 'email' : 'both']);
      });
  }
  Object.assign(acc.props, { TWILIO_SID: 'demo', TWILIO_TOKEN: 'demo', TWILIO_FROM: '+19195550100' });
  saveAccount(acc);
  recompute();
  app.render();
  app.setStatus?.('');
}

async function resetDemo() {
  if (!confirm('Start the demo over? This puts back the made-up week, drivers and an empty TABLE sheet. Your notes for the team are kept.')) return;
  stopSimulation();
  local.clearAll();
  localStorage.removeItem('table-demo.v1.google');
  for (const k of Object.keys(localStorage)) if (k.startsWith('demo.table-driver')) localStorage.removeItem(k);
  await Promise.all(
    [DB_NAME, 'table-driver-checkin-demo'].map(
      (name) =>
        new Promise((resolve) => {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = req.onerror = req.onblocked = resolve;
        }),
    ),
  );
  location.reload();
}

// ---------- the demo bar ----------

function mountBar() {
  const bar = el(html`
    <div class="demo-bar" role="region" aria-label="Demo">
      <span class="demo-tag">Demo</span>
      <span class="demo-msg">Made-up families and drivers. Nothing leaves this browser.</span>
      <span class="demo-actions">
        <button class="demo-btn primary" data-demo="tour">Guided tour</button>
        <button class="demo-btn" data-demo="driver">Try the driver app</button>
        <button class="demo-btn" data-demo="simulate">Simulate deliveries</button>
        <button class="demo-btn" data-demo="sheet">TABLE’s sheet <span class="demo-count" data-count="mail"></span></button>
        <button class="demo-btn" data-demo="notes">Notes for the team <span class="demo-count" data-count="notes"></span></button>
        <button class="demo-btn quiet" data-demo="reset">Reset</button>
      </span>
    </div>`);
  document.body.prepend(bar);
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-demo]');
    if (!b) return;
    const act = b.dataset.demo;
    if (act === 'tour') openTourMenu();
    else if (act === 'driver') openDriverApp();
    else if (act === 'simulate') openSimulator();
    else if (act === 'sheet') openSheet();
    else if (act === 'notes') openNotes();
    else if (act === 'reset') resetDemo();
  });
  refreshBar();
  setInterval(refreshBar, 4000);
}

function refreshBar() {
  const acc = loadAccount();
  const mail = acc.mail.length + acc.texts.length;
  const notes = loadNotes().length;
  const set = (k, v) => {
    const c = document.querySelector(`.demo-bar [data-count="${k}"]`);
    if (c) c.textContent = v ? String(v) : '';
  };
  set('mail', mail);
  set('notes', notes);
  const sim = document.querySelector('.demo-bar [data-demo="simulate"]');
  if (sim) sim.textContent = sim_.running ? `Simulating… ${sim_.sent} of ${sim_.total}` : 'Simulate deliveries';
}

// ---------- welcome + tour ----------

function welcome() {
  const m = openModal({ title: 'Welcome to the TABLE route sheets demo' });
  mount(
    m.body,
    html`
      <div class="demo-welcome">
        <p>This is the real app with a <b>made-up week</b>: 59 pretend households on 4 routes, 4 pretend drivers, and a pretend version of TABLE’s Google Sheet that lives in this browser. Click anything. You can’t break it, and <b>Reset</b> (top right) puts it all back.</p>
        <p>The guided tour shows where everything is in about 10 minutes, in short chapters. Some steps ask you to click things yourself.</p>
        <p class="muted">As you go, use <b>Notes for the team</b> to write down anything that is confusing, missing or wrong. That is the point of the demo.</p>
        <div class="row"><button class="btn btn-primary" data-start>Start the tour</button><button class="btn" data-menu>Pick a chapter</button><button class="btn btn-quiet" data-close-w>Explore on my own</button></div>
      </div>`,
  );
  m.body.querySelector('[data-start]').addEventListener('click', () => {
    m.close();
    startChapter(0);
  });
  m.body.querySelector('[data-menu]').addEventListener('click', () => {
    m.close();
    openTourMenu();
  });
  m.body.querySelector('[data-close-w]').addEventListener('click', () => m.close());
}

function openTourMenu() {
  const done = new Set(local.load(DONE, []));
  const m = openModal({ title: 'Guided tour' });
  mount(
    m.body,
    html`
      <p class="muted">Short chapters. Take them in order the first time, or jump to the part you care about.</p>
      <ol class="demo-chapters">
        ${CHAPTERS.map(
          (c, i) => html`<li><button class="demo-chapter ${done.has(c.id) ? 'done' : ''}" data-ch="${i}">
            <span class="demo-ch-n">${done.has(c.id) ? '✓' : i + 1}</span>
            <span><strong>${c.title}</strong><span class="muted">${c.blurb}</span></span>
            <span class="muted">${c.minutes} min</span></button></li>`,
        )}
      </ol>`,
  );
  m.body.querySelectorAll('[data-ch]').forEach((b) =>
    b.addEventListener('click', () => {
      m.close();
      startChapter(Number(b.dataset.ch));
    }),
  );
}

function startChapter(i) {
  const c = CHAPTERS[i];
  if (!c) return;
  demo.tour?.close();
  const ctx = { app, state, openDriverApp, openSimulator, startSimulation, openSheet, openNotes, closeModals };
  const steps = c.steps(ctx);
  demo.chapter = c.title;
  demo.tour = runTour(steps, {
    chapter: `${i + 1}. ${c.title}`,
    zoomRoot: document.getElementById('app'),
    nextLabel: CHAPTERS[i + 1] && !c.noAutoNext ? `Next: ${CHAPTERS[i + 1].title}` : 'Finish',
    onClose(finished) {
      demo.tour = null;
      demo.chapter = '';
      c.cleanup?.(ctx);
      if (!finished) return;
      local.save(DONE, [...new Set([...local.load(DONE, []), c.id])]);
      if (!CHAPTERS[i + 1]) toast('That’s the whole tour. Keep exploring, and leave notes for the team.');
      else if (c.noAutoNext) toast(`When you’re ready: Guided tour, then “${CHAPTERS[i + 1].title}”.`, { timeout: 8000 });
      else startChapter(i + 1);
    },
  });
}

/** Close any app dialog (tour steps use this to get back to a clean screen). */
function closeModals() {
  document.querySelectorAll('.modal-backdrop [data-close], .overlay [data-close]').forEach((b) => b.click());
}

// ---------- driver app in a phone frame ----------

function routeOptions(selected) {
  return state.routes.map((r) => html`<option value="${r.id}" ${r.id === selected ? raw('selected') : ''}>${r.name}${r.driver ? ` · ${r.driver}` : ''}</option>`);
}

function openDriverApp(routeId) {
  const first = routeId || state.panelRoute || state.routes[0]?.id;
  if (!first) return toast('Load a week first.');
  const m = openModal({ title: 'The driver app', wide: true });
  m.root.classList.add('demo-phone-modal');
  mount(
    m.body,
    html`
      <div class="demo-phone-wrap">
        <div class="demo-phone"><iframe title="Driver app" data-phone allow="geolocation; camera; clipboard-write"></iframe></div>
        <div class="demo-phone-side">
          <label class="field"><span>Route</span><select data-route>${routeOptions(first)}</select></label>
          <p>This is what a driver sees after scanning the <b>Driver app</b> code on their route sheet, or opening the link in the text you send them.</p>
          <ul class="demo-list">
            <li>The pretend GPS puts the driver near their next stop.</li>
            <li>Use <b>Use a sample photo</b> instead of the camera.</li>
            <li>Every tap goes to the pretend TABLE sheet, so it shows on <b>Live</b> and in <b>TABLE’s sheet</b>.</li>
          </ul>
          <p class="muted small">On your own phone the link works too, but your phone keeps its own pretend sheet, so its taps don’t show on this computer.</p>
          <div class="row"><button class="btn" data-driver-tour>Tour of the driver app</button><a class="btn btn-quiet" data-newtab target="_blank" rel="noopener">Open in a new tab</a></div>
        </div>
      </div>`,
  );
  const frame = m.body.querySelector('[data-phone]');
  const select = m.body.querySelector('[data-route]');
  const go = () => {
    const r = state.routes.find((x) => x.id === select.value);
    const link = r ? checkinLink(r) : '';
    frame.src = link;
    m.body.querySelector('[data-newtab]').href = link;
  };
  select.addEventListener('change', go);
  m.body.querySelector('[data-driver-tour]').addEventListener('click', () => frame.contentWindow?.tableDemoTour?.());
  go();
  return m;
}

// ---------- delivery-day simulator ----------

const sim_ = { running: false, timer: null, plans: [], sent: 0, total: 0 };
const NOTES_FOR_PROBLEMS = ['Gate was locked, no code on the sheet', 'No answer, building door needs a buzzer', 'House number not visible from the road'];

function planFor(route, i) {
  const link = checkinLink(route);
  const p = link ? decodePayload(link.split('#')[1]) : null;
  if (!p) return null;
  const stops = stopsFromPayload(p);
  const steps = [{ type: 'start' }];
  stops.forEach((s, k) => {
    const problem = (k + i) % 9 === 4;
    steps.push(problem ? { type: 'problem', stop: s, reason: PROBLEM_REASONS[(k + i) % 3], note: NOTES_FOR_PROBLEMS[(k + i) % 3] } : { type: 'delivered', stop: s, photo: (k + i) % 4 !== 3 });
  });
  steps.push({ type: 'finish' });
  return { p, steps, next: 0, at: Date.now() + 800 + i * 2500, pace: 2200 + ((i * 977) % 2400), device: `demo-phone-${i + 1}` };
}

async function send(plan, step) {
  const extra = { device: plan.device };
  if (step.reason) Object.assign(extra, { reason: step.reason, note: step.note });
  if (step.photo) extra.photo = samplePhotoBase64(Math.floor(Math.random() * 5));
  const event = makeEvent(plan.p, step.type, step.stop || null, extra);
  await fetch(DEMO_URL, { method: 'POST', body: JSON.stringify({ action: 'checkin', key: DEMO_KEY, event }) });
}

function startSimulation() {
  stopSimulation();
  sim_.plans = state.routes.map(planFor).filter(Boolean);
  sim_.total = sim_.plans.reduce((n, p) => n + p.steps.length, 0);
  sim_.sent = 0;
  sim_.running = true;
  let busy = false;
  sim_.timer = setInterval(async () => {
    if (busy) return;
    busy = true;
    try {
      const now = Date.now();
      for (const plan of sim_.plans) {
        if (plan.next >= plan.steps.length || plan.at > now) continue;
        await send(plan, plan.steps[plan.next++]);
        sim_.sent++;
        plan.at = now + plan.pace * (0.7 + Math.random() * 0.6);
      }
      if (sim_.plans.every((p) => p.next >= p.steps.length)) {
        stopSimulation();
        toast('Every simulated driver has finished. Open TABLE’s sheet to see the rows and the family emails.');
      }
    } finally {
      busy = false;
      refreshBar();
    }
  }, 400);
  refreshBar();
}

function stopSimulation() {
  clearInterval(sim_.timer);
  sim_.running = false;
  refreshBar();
}

function clearTaps() {
  stopSimulation();
  const acc = loadAccount();
  acc.sheets.Deliveries = acc.sheets.Deliveries.slice(0, 1);
  acc.mail = [];
  acc.texts = [];
  acc.photos = {};
  saveAccount(acc);
  refreshBar();
}

function openSimulator() {
  const m = openModal({ title: 'Simulate a delivery day' });
  const paint = () =>
    mount(
      m.body,
      html`
        <p>Pretend drivers work through every route: they tap <b>Start route</b>, mark each stop <b>Delivered</b> with a photo (now and then a <b>Problem</b>), then <b>Finish</b>. It takes about two minutes.</p>
        <p>Watch it on <b>Live</b>. Families who asked to be told get an email or text in <b>TABLE’s sheet</b>.</p>
        <p class="muted small">${sim_.running ? `Running: ${sim_.sent} of ${sim_.total} taps sent.` : `${plural(Math.max(0, loadAccount().sheets.Deliveries.length - 1), 'tap')} in TABLE’s sheet so far.`}</p>
        <div class="row">
          ${sim_.running ? html`<button class="btn" data-stop>Pause</button>` : html`<button class="btn btn-primary" data-go>Start and open Live</button>`}
          <button class="btn btn-quiet" data-clear>Clear all taps</button>
        </div>`,
    );
  paint();
  m.body.addEventListener('click', (e) => {
    if (e.target.closest('[data-go]')) {
      m.close();
      startSimulation();
      app.show('live');
    } else if (e.target.closest('[data-stop]')) {
      stopSimulation();
      paint();
    } else if (e.target.closest('[data-clear]')) {
      if (confirm('Remove every tap, photo and family message from the pretend sheet?')) {
        clearTaps();
        paint();
        toast('The pretend sheet is empty again.');
      }
    }
  });
}

// ---------- the pretend TABLE sheet ----------

function openSheet(tab = 'deliveries') {
  const m = openModal({ title: 'TABLE’s Google Sheet (pretend)', wide: true });
  m.root.classList.add('demo-sheet-modal');
  let current = tab;
  const paint = () => {
    const acc = loadAccount();
    const del = acc.sheets.Deliveries || [[]];
    const con = acc.sheets.Contacts || [[]];
    const tabs = [
      ['deliveries', `Deliveries (${Math.max(0, del.length - 1)})`],
      ['contacts', `Contacts (${Math.max(0, con.length - 1)})`],
      ['emails', `Emails sent (${acc.mail.length})`],
      ['texts', `Texts sent (${acc.texts.length})`],
    ];
    const table = (rows, newestFirst) => {
      const body = rows.slice(1);
      const shown = (newestFirst ? [...body].reverse() : body).slice(0, 300);
      return html`<div class="demo-table-wrap"><table class="demo-table"><thead><tr>${rows[0].map((h) => html`<th>${h}</th>`)}</tr></thead>
        <tbody>${shown.length ? shown.map((r) => html`<tr>${rows[0].map((_, i) => html`<td>${cellText(r[i])}</td>`)}</tr>`) : html`<tr><td colspan="${rows[0].length}" class="muted">Nothing yet.</td></tr>`}</tbody></table></div>`;
    };
    let content;
    if (current === 'deliveries') {
      content = html`<p class="muted small">In real use this is a Google Sheet in TABLE’s own Google account. Each tap a driver makes is a row. Newest first.</p>${table(del, true)}`;
    } else if (current === 'contacts') {
      content = html`<p class="muted small">Families who asked to be told when their food arrives. TABLE staff type these in by hand; the app never sees them. <b>Notify by</b> is the family’s consent: empty means never message them.</p>${table(con, false)}
        <form class="demo-add-contact" data-add-contact>
          <strong>Add a family</strong>
          <input name="street" placeholder="Street, like 1200 Quail Hollow Rd" required />
          <input name="unit" placeholder="Unit (blank for a house)" />
          <input name="email" type="email" placeholder="Email (made up)" />
          <select name="notify"><option value="email">email</option><option value="text">text</option><option value="both">both</option><option value="">(not asked)</option></select>
          <button class="btn btn-small">Add</button>
        </form>`;
    } else if (current === 'emails') {
      content = acc.mail.length
        ? html`<p class="muted small">What families would get by email. Here nothing is sent.</p><div class="demo-mails">${[...acc.mail].reverse().map(
            (x) => html`<article class="demo-mail"><header><strong>${x.subject}</strong><span class="muted small">To ${x.to} · ${timeText(x.at)}</span></header>
              ${String(x.body || '').split('\n\n').map((para) => html`<p>${para}</p>`)}
              ${x.photo && photoUrl(x.photo) ? html`<img src="${photoUrl(x.photo)}" alt="Photo of the delivery" />` : x.photo ? html`<p class="muted small">(Photo removed to save space in this browser.)</p>` : ''}</article>`,
          )}</div>`
        : html`<p class="muted">No emails yet. Run <b>Simulate deliveries</b>, or deliver a stop with a photo in the driver app. Only families on the Contacts tab with “email” or “both” get one.</p>`;
    } else {
      content = acc.texts.length
        ? html`<p class="muted small">What families would get by text (in real use this needs a paid Twilio account). Texts carry no photo. Here nothing is sent.</p><ul class="demo-texts">${[...acc.texts].reverse().map((t) => html`<li><span class="muted small">To ${t.to} · ${timeText(t.at)}</span><span class="demo-bubble">${t.body}</span></li>`)}</ul>`
        : html`<p class="muted">No texts yet. Only families with “text” or “both” on the Contacts tab get one.</p>`;
    }
    mount(
      m.body,
      html`<div class="demo-tabs" role="tablist">${tabs.map(([id, label]) => html`<button role="tab" aria-selected="${id === current}" data-tab="${id}">${label}</button>`)}</div><div data-sheet-content>${content}</div>`,
    );
  };
  paint();
  m.body.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) {
      current = t.dataset.tab;
      paint();
    }
  });
  m.body.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-add-contact]');
    if (!f) return;
    e.preventDefault();
    const d = new FormData(f);
    const acc = loadAccount();
    acc.sheets.Contacts.push([String(d.get('street')).trim(), String(d.get('unit')).trim(), '', String(d.get('email')).trim(), '', String(d.get('notify'))]);
    saveAccount(acc);
    paint();
    toast('Added to the pretend Contacts tab.');
  });
  const t = setInterval(() => (document.body.contains(m.root) ? !m.body.contains(document.activeElement) && paint() : clearInterval(t)), 3000);
  return m;
}

function cellText(v) {
  const s = v == null ? '' : String(v);
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return timeText(s);
  if (/^https:\/\/drive\.google\.com\/file\/d\//.test(s)) return 'photo';
  return s;
}

function timeText(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}

// ---------- notes for the team ----------

function loadNotes() {
  try {
    return JSON.parse(localStorage.getItem(NOTES) || '[]');
  } catch {
    return [];
  }
}
const saveNotes = (n) => localStorage.setItem(NOTES, JSON.stringify(n));

const VIEW_NAMES = { week: 'This week', live: 'Live', families: 'New families', drivers: 'Drivers', settings: 'Settings', columns: 'Match columns' };
function whereNow() {
  const parts = [VIEW_NAMES[state.view] || state.view];
  const r = state.panelRoute && state.routes.find((x) => x.id === state.panelRoute);
  if (r) parts.push(r.name);
  if (demo.chapter) parts.push(`tour: ${demo.chapter}`);
  return parts.join(' · ');
}

function notesText(notes) {
  return notes.map((n, i) => `${i + 1}. [${n.where}] ${n.text}`).join('\n\n');
}

function openNotes() {
  const m = openModal({ title: 'Notes for the team' });
  const where = whereNow();
  const paint = () => {
    const notes = loadNotes();
    mount(
      m.body,
      html`
        <p class="muted small">What is confusing, missing or wrong? What would make your Monday easier? Notes stay in this browser until you copy, download or email them.</p>
        <form data-note class="demo-note-form">
          <textarea name="text" rows="3" required placeholder="For example: I expected to see the driver’s phone number on the route sheet."></textarea>
          <div class="row"><span class="muted small">About: ${where}</span><button class="btn btn-primary btn-small">Save note</button></div>
        </form>
        ${notes.length
          ? html`<ol class="demo-notes">${notes.map((n, i) => html`<li><span class="muted small">${n.where}</span><p>${n.text}</p><button class="link-btn" data-del="${i}">Delete</button></li>`)}</ol>
            <div class="row"><button class="btn" data-copy>Copy all</button><button class="btn" data-download>Download</button><a class="btn" href="${`mailto:?subject=${encodeURIComponent('TABLE route sheets: notes from the demo')}&body=${encodeURIComponent(notesText(notes).slice(0, 1800))}`}">Email them</a></div>`
          : ''}`,
    );
  };
  paint();
  m.body.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-note]');
    if (!f) return;
    e.preventDefault();
    const text = String(new FormData(f).get('text') || '').trim();
    if (!text) return;
    saveNotes([...loadNotes(), { at: new Date().toISOString(), where, text }]);
    paint();
    refreshBar();
    toast('Note saved.');
  });
  m.body.addEventListener('click', (e) => {
    const d = e.target.closest('[data-del]');
    if (d) {
      const notes = loadNotes();
      notes.splice(Number(d.dataset.del), 1);
      saveNotes(notes);
      paint();
      refreshBar();
    } else if (e.target.closest('[data-copy]')) {
      copyText(notesText(loadNotes()), 'Notes copied. Paste them into an email or message.');
    } else if (e.target.closest('[data-download]')) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([notesText(loadNotes())], { type: 'text/plain' }));
      a.download = 'table-demo-notes.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }
  });
  setTimeout(() => m.body.querySelector('textarea')?.focus(), 50);
}
