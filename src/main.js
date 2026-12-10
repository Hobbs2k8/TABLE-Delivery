// App shell: sidebar (This week, Live, Drivers, Settings), top bar (file, warnings,
// search, Replace file), the current view, and the route detail panel.
// No wizard: a loaded file stays loaded (store/local.js) until replaced.

import 'leaflet/dist/leaflet.css';
import '@fontsource/arvo/latin-400.css';
import '@fontsource/arvo/latin-700.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/print.css';

import { state, recompute, hasWeek, restoreWeek, totalsOf, persistWeek } from './state.js';
import { DEFAULT_RULES } from './lib/makeRoutes.js';
import { num, plural } from './lib/text.js';
import { list, getSetting, setSetting } from './store/db.js';
import * as local from './store/local.js';
import { configure as configureSync, syncNow, scheduleSync } from './store/sync.js';
import { cachedPoints } from './services/geocode.js';
import { html, raw, mount, icons } from './ui/dom.js';
import { loadFile, ACCEPT } from './ui/fileLoad.js';
import { renderWeek } from './ui/week.js';
import { renderLive } from './ui/liveView.js';
import { renderRoutePanel } from './ui/routePanel.js';
import { renderDrivers } from './ui/driversView.js';
import { renderFamilies } from './ui/familiesView.js';
import { renderSettings } from './ui/settingsView.js';
import { renderColumns } from './ui/columnsView.js';
import { openSearch } from './ui/search.js';
import { openWarnings, warningCount, hasMapItems } from './ui/warnings.js';
import { closePicker } from './ui/combobox.js';
import { startRouteMemory } from './ui/routeMemory.js';

const $ = (id) => document.getElementById(id);
const shell = $('app');
const sidebar = $('sidebar');
const topbar = $('topbar');
const main = $('main');
const panel = $('panel');
const fileInput = $('file-input');
fileInput.accept = ACCEPT;

let statusText = '';
let savedAt = null;

export const app = {
  state,
  render,
  /** Save this week's file and changes (moves, made routes) to this browser. */
  persist: () => persistWeek(),
  show(view) {
    state.view = view;
    sidebar.classList.remove('open');
    render();
    main.focus({ preventScroll: true });
  },
  /** Open a route in the detail panel (and highlight one stop, from search). */
  openRoute(id, { stopId } = {}) {
    const r = state.routes.find((x) => x.id === id);
    if (!r) return;
    if (state.day !== 'all' && r.day !== state.day) state.day = 'all';
    state.panelRoute = id;
    state.panelStop = stopId || null;
    if (state.view !== 'week') state.view = 'week';
    render();
    // Keep the keyboard on the table: arrows move, the panel follows.
    const row = main.querySelector(`tr[data-route="${CSS.escape(id)}"]`);
    if (row) {
      main.querySelectorAll('tr[data-route]').forEach((r) => r.setAttribute('tabindex', '-1'));
      row.setAttribute('tabindex', '0');
      row.focus({ preventScroll: false });
      row.scrollIntoView({ block: 'nearest' });
    }
  },
  closePanel() {
    const id = state.panelRoute;
    state.panelRoute = null;
    state.panelStop = null;
    render();
    main.querySelector(`tr[data-route="${CSS.escape(id || '')}"]`)?.focus();
  },
  chooseFile() {
    fileInput.value = '';
    fileInput.click();
  },
  setStatus(text) {
    statusText = text;
    renderTopbar();
  },
  /** Reload saved complexes and pins, then rebuild routes. */
  async reloadPlaces() {
    [state.complexes, state.pins, state.addressBook] = await Promise.all([list('complexes'), list('pins'), list('addresses')]);
    recompute();
    render();
  },
  async noteChange() {
    await setSetting('unsavedChanges', (await getSetting('unsavedChanges', 0)) + 1);
    scheduleSync();
  },
  /** Save TABLE's check-in URL and key (or clear them), then sync building pins. */
  async setCheckin(c) {
    state.checkin = { url: (c?.url || '').trim(), key: (c?.key || '').trim() };
    await setSetting('checkin', state.checkin).catch(() => {});
    configureSync(state.checkin);
    await syncNow();
    render();
  },
};

// ---------- Sidebar ----------
function renderSidebar() {
  const nav = [
    ['week', 'This week', hasWeek() ? state.routes.length : ''],
    ['live', 'Live', ''],
    ['families', 'New families', state.families.list.filter((f) => !f.weeks.length || f.weeks.includes(state.fileName)).length || ''],
    ['drivers', 'Drivers', state.drivers.length || ''],
    ['settings', 'Settings', ''],
  ];
  const current = state.view === 'columns' ? 'week' : state.view;
  mount(
    sidebar,
    html`
      <a class="logo" href="./" aria-label="TABLE Route Sheets">
        <img class="logo-img logo-light" src="${import.meta.env.BASE_URL}table-logo.png" alt="TABLE" width="70" height="40" />
        <img class="logo-img logo-dark" src="${import.meta.env.BASE_URL}table-logo-dark.png" alt="TABLE" width="70" height="40" />
        <span class="logo-sub">Route sheets</span>
      </a>
      <button class="icon-btn menu-toggle" data-menu aria-label="Menu" aria-expanded="${sidebar.classList.contains('open')}">${raw(icons.menu)}</button>
      <nav aria-label="Views">
        ${nav.map(([id, label, count]) => html`<button class="nav-item" data-view="${id}" ${id === current ? raw('aria-current="page"') : ''}><span>${label}</span><span class="count">${count}</span></button>`)}
      </nav>
      <p class="sidebar-foot">Family data stays in this browser.</p>`,
  );
}
sidebar.addEventListener('click', (e) => {
  const b = e.target.closest('[data-view]');
  if (b) app.show(b.dataset.view);
  if (e.target.closest('[data-menu]')) {
    sidebar.classList.toggle('open');
    renderSidebar();
  }
});

// ---------- Top bar ----------
function fmtDate(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + ', ' + d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function renderTopbar() {
  const t = totalsOf(state.routes);
  const nWarn = warningCount();
  const summary = hasWeek()
    ? [
        `Uploaded ${fmtDate(state.uploadedAt)}`,
        plural(t.routes, 'route'),
        `${num(state.stops.length)} households`,
        `${num(state.stops.reduce((n, x) => n + (x.bags ?? 0), 0))} bags`,
      ].join(' · ')
    : '';
  mount(
    topbar,
    html`
      <div class="file">
        ${hasWeek() ? html`<strong title="${state.fileName}">${state.fileName}</strong><span class="meta">${statusText || summary}</span>` : html`<span class="meta">${statusText || 'No file loaded'}</span>`}
      </div>
      <span class="spacer"></span>
      <span class="saved" id="saved" title="${savedAt ? `Saved in this browser at ${savedAt.toLocaleTimeString()}` : ''}">${savedAt ? 'Saved' : ''}</span>
      ${nWarn || (hasWeek() && hasMapItems())
        ? html`<button class="btn btn-quiet ${nWarn ? 'warn-btn' : ''}" data-warnings aria-haspopup="dialog">${nWarn ? plural(nWarn, 'warning') : 'Map checks'}</button>`
        : ''}
      <button class="btn search-btn" data-search aria-label="Search (press /)">${raw(icons.search)}<span class="label-long">Search</span><kbd>/</kbd></button>
      ${hasWeek() ? html`<button class="btn" data-replace>Replace file</button>` : ''}`,
  );
}
topbar.addEventListener('click', (e) => {
  if (e.target.closest('[data-search]')) openSearch(app);
  else if (e.target.closest('[data-replace]')) app.chooseFile();
  else if (e.target.closest('[data-warnings]')) openWarnings(e.target.closest('[data-warnings]'), app);
});

local.onSaved(() => {
  savedAt = new Date();
  const s = document.getElementById('saved');
  if (s) {
    s.textContent = 'Saved';
    s.title = `Saved in this browser at ${savedAt.toLocaleTimeString()}`;
  }
});

// ---------- Views ----------
export function render() {
  closePicker();
  renderSidebar();
  renderTopbar();
  const views = { week: renderWeek, live: renderLive, families: renderFamilies, drivers: renderDrivers, settings: renderSettings, columns: renderColumns };
  (views[state.view] || renderWeek)(main, app);
  const showPanel = state.view === 'week' && Boolean(state.panelRoute);
  panel.hidden = !showPanel;
  shell.classList.toggle('has-panel', showPanel);
  if (showPanel) renderRoutePanel(panel, app);
}

// ---------- Files: choose, or drop anywhere ----------
fileInput.addEventListener('change', () => fileInput.files[0] && loadFile(fileInput.files[0], app));
const drop = $('drop');
let dragDepth = 0;
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  drop.hidden = false;
});
window.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) drop.hidden = true;
});
window.addEventListener('dragover', (e) => hasFiles(e) && e.preventDefault());
window.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  drop.hidden = true;
  const f = e.dataTransfer.files[0];
  if (f) loadFile(f, app);
});

// ---------- Keyboard ----------
const typing = (t) => t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
const modalOpen = () => document.querySelector('.overlay, .modal-backdrop, .palette, .popover');
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    openSearch(app);
  } else if (e.key === '/' && !typing(e.target) && !modalOpen()) {
    e.preventDefault();
    openSearch(app);
  } else if (e.key === 'Escape' && state.panelRoute && !modalOpen()) {
    e.preventDefault();
    app.closePanel();
  }
});

// ---------- Theme (per computer, a convenience) ----------
export function applyTheme() {
  const t = local.load('theme', 'auto');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
  else delete document.documentElement.dataset.theme;
}

// ---------- Start ----------
async function start() {
  applyTheme();
  state.drivers = local.loadDrivers();
  state.families = local.loadFamilies();
  state.weekAssign = local.loadAssignments();
  state.day = local.loadUi().day || 'all';
  try {
    [state.complexes, state.pins, state.addressBook, state.perLink, state.rules, state.checkin] = await Promise.all([
      list('complexes'),
      list('pins'),
      list('addresses'),
      getSetting('perLink', 10),
      getSetting('routeRules', DEFAULT_RULES),
      getSetting('checkin', { url: '', key: '' }),
    ]);
  } catch {
    // IndexedDB blocked (some private windows): the app still works for this session.
  }
  await startRouteMemory(); // past weeks' routes, so this week can keep them
  if (restoreWeek()) {
    state.lookups = await cachedPoints(state.baseStops).catch(() => new Map());
  }
  recompute();
  render();
  configureSync(state.checkin, { pulled: () => app.reloadPlaces() });
  syncNow();
}

// The demo build (npm run build:demo) adds made-up data, a pretend TABLE sheet and a
// guided tour. In the normal build this branch and src/demo/ are left out entirely.
if (import.meta.env.MODE === 'demo') {
  import('./demo/coordinator.js').then(async (demo) => {
    demo.beforeStart();
    await start();
    await demo.afterStart(app);
  });
} else {
  start();
}

// For the console while debugging: window.tableApp.state
window.tableApp = app;
