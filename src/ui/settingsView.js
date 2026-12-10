// Settings: backup, data, map links, address list, driver check-in, saved
// places, appearance, sample data, privacy.

import { state, recompute, hasWeek } from '../state.js';
import { MAX_STOPS_PER_LINK } from '../lib/mapsLinks.js';
import { setSetting } from '../store/db.js';
import { downloadBackup, restoreBackup } from '../store/backup.js';
import { testConnection, status as syncStatus, enabled as syncEnabled } from '../store/sync.js';
import * as local from '../store/local.js';
import { html, mount, toast, plural } from './dom.js';
import { openSavedPlaces } from './savedPlaces.js';
import { startList, openNewAddresses } from './addressList.js';
import { loadFile } from './fileLoad.js';
import { loadRouteMemory } from './routeMemory.js';

const section = (title, desc, controls) => html`<section class="setting"><div><h2>${title}</h2>${desc ? html`<p class="desc">${desc}</p>` : ''}</div><div class="controls">${controls}</div></section>`;

export function renderSettings(main, app) {
  const theme = local.load('theme', 'auto');
  const listStarted = state.addressBook.length > 0;
  mount(
    main,
    html`<div class="view settings">
      <div class="view-head"><h1>Settings</h1></div>

      ${section(
        'Backup',
        'Drivers, usual routes, this week’s assignments, preferences, building pins and the address list. Not the weekly file.',
        html`<div class="row"><button class="btn btn-primary" data-export>Export backup</button><label class="btn">Import backup<input type="file" accept=".json,application/json" hidden data-import /></label></div>
        <p class="desc" id="backup-status" role="status"></p>`,
      )}

      ${section(
        'Google Maps links',
        `Stops per link. The Google Maps app takes up to ${MAX_STOPS_PER_LINK}; a phone browser without the app takes 4.`,
        html`<input class="input" style="width:80px" type="number" min="1" max="${MAX_STOPS_PER_LINK}" value="${state.perLink}" data-per-link aria-label="Stops per link" />`,
      )}

      ${section(
        'Address list',
        'Street, town and unit of every door TABLE delivers to, so new addresses get flagged each week. No names.',
        listStarted
          ? html`<p>${plural(state.addressBook.length, 'door')} saved.${state.fresh.length ? ` ${state.fresh.length} new this week.` : ''}</p>${state.fresh.length ? html`<button class="btn" data-review-new>Review new addresses</button>` : ''}`
          : html`<button class="btn" data-start-list ${hasWeek() ? '' : 'disabled'}>Start from this week’s file</button>`,
      )}

      ${section(
        'Driver app check-in, delivery photos and shared pins',
        html`Optional. Connects to a Google Sheet in TABLE’s account: drivers’ Delivered taps and delivery photos arrive there (and, if TABLE lists a family on the sheet’s Contacts tab, they are told by email or text), and building pins are shared between computers. The driver app’s map and list work without it. <a href="https://github.com/Hobbs2k8/TABLE-Delivery/blob/main/docs/CHECKIN-SETUP.md" target="_blank" rel="noopener noreferrer">Setup guide</a>`,
        html`<label class="field" style="width:min(460px,100%)"><span>Web app URL</span><input id="ci-url" type="url" autocomplete="off" spellcheck="false" placeholder="https://script.google.com/macros/s/…/exec" value="${state.checkin?.url || ''}" /></label>
          <label class="field" style="width:min(460px,100%)"><span>Key</span><input id="ci-key" type="text" autocomplete="off" spellcheck="false" value="${state.checkin?.key || ''}" /></label>
          <div class="row"><button class="btn" data-ci-save>Test and save</button>${state.checkin?.url ? html`<button class="btn btn-quiet" data-ci-off>Turn off</button>` : ''}</div>
          <p class="desc" id="ci-status" role="status">${syncEnabled() ? (syncStatus.error ? `Connected. Last sync failed: ${syncStatus.error}` : `Connected.${syncStatus.lastAt ? ` Pins synced ${syncStatus.lastAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : ''}`) : 'Off.'}</p>`,
      )}

      ${section('Building pins', 'Apartment complexes and house pins saved on this computer.', html`<button class="btn" data-places>Saved complexes and pins</button>`)}

      ${section(
        'Appearance',
        '',
        html`<select class="input" style="width:160px" data-theme aria-label="Appearance">
          ${['auto', 'light', 'dark'].map((t) => html`<option value="${t}" ${t === theme ? 'selected' : ''}>${{ auto: 'Match computer', light: 'Light', dark: 'Dark' }[t]}</option>`)}
        </select>`,
      )}

      ${section('Sample data', 'Made-up files for trying the app.', html`<div class="row"><button class="btn" data-sample="table-sample-workbook.xlsx">TABLE workbook</button><button class="btn" data-sample="table-master-sample.xlsx">Unrouted list</button><button class="btn" data-sample="sample-week.csv">Routific export</button></div>`)}

      ${section('Clear all data', 'Removes the weekly file, drivers, assignments, preferences, building pins, the address list and remembered routes from this browser.', html`<button class="btn btn-danger" data-clear>Clear all data</button>`)}

      ${section(
        'Privacy',
        '',
        html`<p class="muted">The weekly file is read in this browser and kept only here. Names, phone numbers, apartment numbers and diet notes are never sent anywhere. Street addresses go to OpenStreetMap only to place apartment complexes, or households when you choose Find on the map. Drivers and assignments stay in this browser unless you export a backup.</p>`,
      )}
    </div>`,
  );

  const $ = (sel) => main.querySelector(sel);
  $('[data-export]').addEventListener('click', async () => {
    await downloadBackup();
    toast('Backup downloaded. Keep it on TABLE’s shared drive.');
  });
  $('[data-import]').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const out = $('#backup-status');
    try {
      const r = await restoreBackup(JSON.parse(await file.text()));
      state.drivers = local.loadDrivers();
      state.weekAssign = local.loadAssignments();
      state.families = local.loadFamilies();
      await loadRouteMemory();
      await app.reloadPlaces();
      toast(`Imported ${plural(r.drivers, 'driver')}, ${plural(r.complexes, 'complex', 'complexes')}, ${plural(r.pins, 'pin')}.`);
    } catch (err) {
      out.textContent = err instanceof SyntaxError ? 'That file isn’t a backup.' : err.message;
    }
  });
  $('[data-per-link]').addEventListener('change', async (e) => {
    const n = Math.max(1, Math.min(MAX_STOPS_PER_LINK, Math.round(Number(e.target.value)) || MAX_STOPS_PER_LINK));
    state.perLink = n;
    e.target.value = n;
    await setSetting('perLink', n).catch(() => {});
    recompute();
    toast(`Links hold up to ${n} stops.`);
  });
  $('[data-start-list]')?.addEventListener('click', () => startList(app));
  $('[data-review-new]')?.addEventListener('click', () => openNewAddresses(app));
  $('[data-places]').addEventListener('click', () => openSavedPlaces(app));
  $('[data-theme]').addEventListener('change', (e) => {
    local.save('theme', e.target.value);
    const t = e.target.value;
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  });
  main.querySelectorAll('[data-sample]').forEach((b) =>
    b.addEventListener('click', async () => {
      const res = await fetch(`${import.meta.env.BASE_URL}${b.dataset.sample}`);
      loadFile(new File([await res.blob()], b.dataset.sample), app);
    }),
  );
  $('[data-clear]').addEventListener('click', async () => {
    if (!confirm('Clear all data from this browser? This removes the weekly file, drivers, assignments, building pins and the address list. Export a backup first if you need them.')) return;
    local.clearAll();
    await new Promise((resolve) => {
      const req = indexedDB.deleteDatabase('table-route-sheets');
      req.onsuccess = req.onerror = req.onblocked = resolve;
    });
    location.reload();
  });
  $('[data-ci-save]').addEventListener('click', async () => {
    const url = $('#ci-url').value.trim();
    const key = $('#ci-key').value.trim();
    const out = $('#ci-status');
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) {
      out.textContent = 'Not an Apps Script web app URL (https://script.google.com/macros/s/…/exec).';
      return;
    }
    if (!key) {
      out.textContent = 'Paste the key from setup().';
      return;
    }
    out.textContent = 'Checking…';
    try {
      await testConnection(url, key);
    } catch (err) {
      out.textContent = err.message;
      return;
    }
    await app.setCheckin({ url, key });
    toast('Connected. Print the sheets again so drivers’ codes send to TABLE’s sheet.');
  });
  $('[data-ci-off]')?.addEventListener('click', async () => {
    await app.setCheckin(null);
    toast('Check-in turned off. Nothing in TABLE’s Sheet was deleted.');
  });
}
