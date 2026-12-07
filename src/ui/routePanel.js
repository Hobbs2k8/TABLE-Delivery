// Route detail panel (right side; full screen on phones). Everything a
// coordinator or driver needs for one route: stops with addresses that open
// in Maps, bags, diet notes, language and notes, the Maps links, and building
// pins with their fixes. Esc closes it.

import { state, recompute } from '../state.js';
import { destinationFor } from '../lib/mapsLinks.js';
import { routeParts } from '../lib/routes.js';
import { moveStopAssignments, formatMinutes } from '../lib/makeRoutes.js';
import { driverMessage } from '../lib/drivers.js';
import { num, plural } from '../lib/text.js';
import { html, raw, mount, icons, copyText, openModal, toast } from './dom.js';
import { printRoutes } from './print.js';
import { sheetDate, buildingText, checkinLink } from './sheet.js';
import { pickDriver } from './week.js';
import { openComplexSetup } from './complexSetup.js';
import { openPinMap } from './pinMap.js';

const mapsSearch = (s) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destinationFor(s)).replace(/%20/g, '+')}`;

/** Where this stop's map link goes, and what to do about it. */
function placeLine(s) {
  const p = s.place;
  if (p.status === 'not-set-up') {
    return html`<span class="warn-text">Main entrance: buildings not set up</span>
      <span class="tools"><button class="link-btn" data-setup="${s.key}">Set up buildings</button><button class="link-btn" data-pin="${s.id}">Pin this house</button></span>`;
  }
  if (p.status === 'unmatched') {
    return html`<span class="warn-text">${s.unit ? `Apt ${s.unit}` : 'No unit'} has no building yet</span>
      <span class="tools"><button class="link-btn" data-complex="${p.complexId}" data-unit="${s.unit}">Add to a building</button></span>`;
  }
  if (p.kind === 'building') {
    return html`<span>${s.unit ? html`<span class="unit">Apt ${s.unit}</span> · ` : ''}<span class="bldg-tag">${buildingText(p.label)}</span> pin${p.conflict ? html` · <span class="warn-text">two rules match</span>` : ''}</span>
      <span class="tools"><button class="link-btn" data-complex="${p.complexId}" data-unit="${s.unit}">Edit complex</button></span>`;
  }
  if (p.kind === 'pin') {
    return html`<span>${s.unit ? html`<span class="unit">Apt ${s.unit}</span> · ` : ''}Exact pin</span>
      <span class="tools"><button class="link-btn" data-${p.doorId ? 'pin-unit' : 'pin'}="${s.id}">Move pin</button></span>`;
  }
  return html`<span>${s.unit ? html`<span class="unit">Apt ${s.unit}</span> · ` : ''}Street address</span>
    <span class="tools"><button class="link-btn" data-pin="${s.id}">Pin exact spot</button>${s.unit ? html`<button class="link-btn" data-pin-unit="${s.id}">Pin Apt ${s.unit}</button>` : ''}</span>`;
}

function stopItem(s) {
  const regular = (s.bags ?? 0) - (s.special ?? 0);
  const notes = [s.place.note, s.notes].filter(Boolean).join('\n');
  return html`<li class="stop ${state.panelStop === s.id ? 'hit' : ''}" data-stop="${s.id}">
    <span class="n">${s.number}</span>
    <a class="addr" href="${mapsSearch(s)}" target="_blank" rel="noopener noreferrer">${s.street}${s.unit ? `, ${s.unit}` : ''}, ${s.city}</a>
    <span class="bags"><strong>${regular}</strong>${s.special ? html` + <strong>${s.special}</strong> special` : ''}</span>
    ${s.newFamily ? html`<span class="newfam">New family: welcome packet${s.language && !/^english$/i.test(s.language) ? ` (${s.language})` : ''}</span>` : ''}
    ${s.dietNotes?.length ? html`<span class="line diet">${s.dietNotes.join('\n')}</span>` : ''}
    <span class="line">${[s.language, s.lastName].filter(Boolean).join(' · ')}</span>
    ${notes ? html`<span class="line notes">${notes}</span>` : ''}
    <span class="line">${placeLine(s)}</span>
    <span class="tools"><button class="link-btn" data-move="${s.id}">Move to another route</button></span>
  </li>`;
}

export function renderRoutePanel(panel, app) {
  const r = state.routes.find((x) => x.id === state.panelRoute);
  if (!r) return;
  const { code, area } = routeParts(r.name);
  const driver = state.drivers.find((d) => d.id === r.driverId);
  const mapsText = r.links.length === 1 ? r.links[0].url : r.links.map((l) => `${l.label}: ${l.url}`).join('\n');

  mount(
    panel,
    html`
      <div class="detail-head">
        <div class="detail-title">
          <h2>Route ${code}${area ? html` <span class="muted" style="font-weight:400">${area}</span>` : ''}</h2>
          <button class="icon-btn" data-close aria-label="Close (Esc)">${raw(icons.close)}</button>
        </div>
        <div class="detail-meta">
          <span>${sheetDate(r) || 'No day'}</span>
          <span>Driver <button class="driver-btn ${driver ? '' : 'is-empty'}" data-driver="${r.id}" aria-haspopup="dialog" aria-expanded="false">${driver?.name || 'Assign'}</button></span>
        </div>
        <div class="detail-meta">
          <span><strong>${r.places}</strong> stops</span>
          <span><strong>${r.households}</strong> households</span>
          <span><strong>${num(r.bags - r.special)}</strong> regular</span>
          <span><strong>${num(r.special)}</strong> special</span>
          ${r.minutes != null ? html`<span>~${formatMinutes(r.minutes)}</span>` : ''}
          ${r.statusText !== 'Ready' ? html`<span class="warn-text">${r.statusText}</span>` : ''}
        </div>
        <div class="detail-actions">
          <button class="btn btn-primary" data-print>Print</button>
          <button class="btn" data-copy-maps>Copy Google Maps link</button>
          <button class="btn" data-copy-msg>Copy message to driver</button>
        </div>
      </div>
      <div class="detail-body">
        <section class="detail-section">
          <h3>Google Maps${r.links.length > 1 ? ` · ${r.links.length} parts` : ''}</h3>
          <ul class="links">
            ${r.links.map((l) => html`<li><a href="${l.url}" target="_blank" rel="noopener noreferrer">${r.links.length > 1 ? l.label : `Open route (${plural(l.places, 'place')})`}</a><button class="icon-btn" data-copy-link="${l.url}" aria-label="Copy ${l.label}">${raw(icons.copy)}</button></li>`)}
          </ul>
        </section>
        <ol class="stop-list" aria-label="Stops">${r.stops.map(stopItem)}</ol>
      </div>`,
  );

  const rerender = () => {
    recompute();
    app.render();
  };
  panel.onclick = (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if ('close' in d) app.closePanel();
    else if ('print' in d) printRoutes([r]);
    else if ('copyMaps' in d) copyText(mapsText, r.links.length > 1 ? `Copied ${r.links.length} Maps links.` : 'Copied the Maps link.');
    else if ('copyMsg' in d) copyText(driverMessage(r, driver, sheetDate(r), checkinLink(r)), `Copied the message${driver ? ` to ${driver.name.split(' ')[0]}` : ''}.`);
    else if (d.copyLink) copyText(d.copyLink, 'Copied the link.');
    else if (d.driver) pickDriver(t, r.id, app, rerender);
    else if (d.setup) {
      const c = state.issues.find((i) => i.kind === 'setup-complex')?.items.find((x) => x.key === d.setup);
      if (c) openComplexSetup(app, { candidate: c });
    } else if (d.complex) openComplexSetup(app, { complexId: d.complex, focusUnit: d.unit });
    else if (d.pin) openPinMap(app, state.stops.find((s) => s.id === d.pin));
    else if (d.pinUnit) openPinMap(app, state.stops.find((s) => s.id === d.pinUnit), null, { door: true });
    else if (d.move) openMoveStop(app, d.move);
  };

  // A search hit: bring that stop into view.
  if (state.panelStop) panel.querySelector(`[data-stop="${CSS.escape(state.panelStop)}"]`)?.scrollIntoView({ block: 'center' });
}

/** Move one household to another route (this week). It goes where it adds the least driving. */
function openMoveStop(app, stopId) {
  const stop = state.stops.find((s) => s.id === stopId);
  const from = state.routes.find((r) => r.stops.some((s) => s.id === stopId));
  if (!stop || !from) return;
  const targets = state.routes
    .filter((r) => r.id !== from.id)
    .sort((a, b) => (a.day === from.day ? 0 : 1) - (b.day === from.day ? 0 : 1) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  const m = openModal({ title: `Move ${stop.street}${stop.unit ? `, ${stop.unit}` : ''}` });
  const bags = stop.bags ?? 0;
  mount(
    m.body,
    html`<p class="muted" style="margin-bottom:8px">Now on ${routeParts(from.name).code}. It goes where it adds the least driving.</p>
      <ul class="place-list">${targets.map((r) => {
        const over = r.bags + bags > state.rules.maxBags;
        return html`<li><span><strong>${routeParts(r.name).code}</strong> <span class="muted">${routeParts(r.name).area}${r.day !== from.day ? ` · ${r.day}` : ''}</span><br />
          <span class="muted small">${plural(r.households, 'household')} · ${r.bags + bags} bags after${over ? ' · over the bag limit' : ''}</span></span>
          <button class="btn btn-small" data-target="${r.id}">Move here</button></li>`;
      })}</ul>`,
  );
  m.body.addEventListener('click', (e) => {
    const id = e.target.closest('[data-target]')?.dataset.target;
    if (!id) return;
    const target = state.routes.find((r) => r.id === id);
    const before = new Map(state.assignments);
    for (const [k, v] of moveStopAssignments(stop, target, state.rules, state.lookups)) state.assignments.set(k, v);
    m.close();
    recompute();
    app.persist();
    app.openRoute(target.id);
    toast(`Moved ${stop.street} to ${routeParts(target.name).code}.`, {
      action: { label: 'Undo', onClick: () => ((state.assignments = before), recompute(), app.persist(), app.render()) },
    });
  });
}
