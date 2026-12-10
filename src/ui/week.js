// This week: the routes table. Day control, bulk actions, inline driver
// picker, quiet flags, day totals in the footer. Click a row (or Enter) to
// open it in the detail panel; arrows move between rows; Space selects.

import { state, recompute, hasWeek, visibleRoutes, routeDays, totalsOf, setRouteDriver, setWeekAssign, saveDrivers } from '../state.js';
import { isUsual, usualDriverOf, swap, promote, newDriver, dayShort, likeness, bestLikeness, MATCH_SHARE } from '../lib/drivers.js';
import { routeParts } from '../lib/routes.js';
import { num, plural } from '../lib/text.js';
import { newId } from '../store/db.js';
import * as local from '../store/local.js';
import { html, raw, mount, copyText, toast } from './dom.js';
import { openPicker } from './combobox.js';
import { printRoutes } from './print.js';
import { driverMessage } from '../lib/drivers.js';
import { sheetDate, checkinLink } from './sheet.js';
import { renderRoutesCard, shouldShowRoutesCard } from './routesCard.js';

const DAY_OPTIONS = ['Tuesday', 'Wednesday', 'Thursday'];

function driverName(id) {
  return state.drivers.find((d) => d.id === id)?.name ?? '';
}

/** Quiet flags next to the driver: booked twice that day; a this-week-only change. */
function driverFlags(r) {
  const out = [];
  if (r.driverId) {
    const twice = state.booked.get(`${r.driverId}|${r.day}`);
    if (twice) {
      const others = twice.filter((id) => id !== r.id).map((id) => routeParts(state.routes.find((x) => x.id === id)?.name).code);
      out.push(html`<span class="flag" title="Also driving ${others.join(', ')} on ${r.day}">Also ${others.join(', ')}</span>`);
    }
    const driver = state.drivers.find((d) => d.id === r.driverId);
    if (!isUsual(driver, r)) {
      const usual = usualDriverOf(state.drivers, r);
      // Picked because it is most like the route this driver had last time (route memory).
      const like = likeness(r, driver, state.profiles.get(driver.id));
      const why = like && like.ratio >= MATCH_SHARE ? `Most like ${driver.name.split(' ')[0]}'s last route: ${like.shared} of ${like.total} stops the same` : '';
      out.push(
        html`<span class="inline-action muted" title="${usual ? `Usually ${usual.name}. ` : why ? `${why}. ` : ''}This week only">${usual ? `Usually ${usual.name.split(' ')[0]} · ` : why ? `${why} · ` : 'This week only · '}<button class="link-btn" data-promote="${r.id}" title="Make this ${driver.name.split(' ')[0]}'s usual route">Make usual</button></span>`,
      );
    }
  }
  return out;
}

function statusCell(r) {
  const cls = r.statusText === 'Ready' ? 'status-ready' : 'status-warn';
  const fresh = r.stops.filter((s) => s.newFamily).length;
  return html`<span class="${cls}">${r.statusText}</span>${fresh ? html` <span class="flag flag-new" title="Bring welcome packets: see the route's stops">${fresh} new ${fresh === 1 ? 'family' : 'families'}</span>` : ''}`;
}

function routeRow(r, i, routes) {
  const { code, area } = routeParts(r.name);
  const selected = state.selected.has(r.id);
  return html`
    <tr data-route="${r.id}" tabindex="${i === 0 ? 0 : -1}" aria-selected="${selected}" class="${state.panelRoute === r.id ? 'open' : ''}">
      <td class="col-check"><input type="checkbox" data-select="${r.id}" ${selected ? raw('checked') : ''} aria-label="Select ${r.title}" tabindex="-1" /></td>
      <td class="col-code">${state.day === 'all' && r.day && !code.startsWith(dayShort(r.day)) ? html`<span class="day-tag">${dayShort(r.day)}</span>` : ''}${code}</td>
      <td class="col-area" title="${area}">${area}</td>
      <td><div class="driver-cell"><button class="driver-btn ${r.driverId ? '' : 'is-empty'}" data-driver="${r.id}" aria-haspopup="dialog" aria-expanded="false" tabindex="-1">${r.driverId ? driverName(r.driverId) : 'Assign'}</button>${driverFlags(r)}</div></td>
      <td class="col-num">${r.places}</td>
      <td class="col-num col-households">${r.households}</td>
      <td class="col-num col-regular">${num(r.bags - r.special)}</td>
      <td class="col-num col-special">${num(r.special)}</td>
      <td class="col-status">${statusCell(r)}</td>
    </tr>`;
}

function footRow(label, sub, routes, cls = '') {
  const t = totalsOf(routes);
  return html`<tr class="${cls}">
    <td></td>
    <td>${label}</td>
    <td class="col-area">${sub}</td>
    <td>${t.noDriver ? `${t.noDriver} without driver` : 'All assigned'}</td>
    <td class="col-num">${num(t.stops)}</td>
    <td class="col-num col-households">${num(t.households)}</td>
    <td class="col-num col-regular">${num(t.regular)}</td>
    <td class="col-num col-special">${num(t.special)}</td>
    <td></td>
  </tr>`;
}

function summaryLine(routes) {
  const t = totalsOf(routes);
  const parts = [];
  if (t.noDriver) parts.push(`${t.noDriver} without a driver`);
  const twice = [...state.booked.keys()].filter((k) => routes.some((r) => `${r.driverId}|${r.day}` === k));
  if (twice.length) parts.push(`${plural(twice.length, 'driver')} booked twice in a day`);
  return parts.join(' · ');
}

export function renderWeek(main, app) {
  if (!hasWeek()) {
    mount(main, html`<div class="empty-state"><p>No file loaded. Drop this week's file anywhere, or</p><button class="btn btn-primary" data-choose>Choose file</button></div>`);
    main.querySelector('[data-choose]').addEventListener('click', () => app.chooseFile());
    return;
  }

  const routes = visibleRoutes();
  const days = routeDays();
  const sel = routes.filter((r) => state.selected.has(r.id));
  const dayLabel = state.day === 'all' ? '' : dayShort(state.day);
  const printTarget = sel.length ? sel : routes;

  mount(
    main,
    html`
      <div class="view">
        <div class="view-head">
          ${days.length > 1
            ? html`<div class="segmented" role="group" aria-label="Day">
                ${[...days.filter((d) => DAY_OPTIONS.includes(d.label)).map((d) => d.label), ...days.filter((d) => !DAY_OPTIONS.includes(d.label)).map((d) => d.label)].map(
                  (d) => html`<button data-day="${d}" aria-pressed="${state.day === d}">${dayShort(d)}<span class="n">${days.find((x) => x.label === d).routes}</span></button>`,
                )}
                <button data-day="all" aria-pressed="${state.day === 'all'}">All<span class="n">${state.routes.length}</span></button>
              </div>`
            : ''}
          ${sel.length
            ? html`<div class="bulk" role="group" aria-label="Selected routes">
                <span>${sel.length} selected</span>
                <button class="btn btn-small" data-bulk="print">Print selected</button>
                <button class="btn btn-small" data-bulk="copy">Copy links</button>
                <button class="btn btn-small" data-bulk="clear">Clear driver</button>
                ${sel.length === 2 ? html`<button class="btn btn-small" data-bulk="swap">Swap drivers</button>` : ''}
                <button class="btn btn-small btn-quiet" data-bulk="none">Deselect</button>
              </div>`
            : html`<span class="status-line">${summaryLine(routes)}</span>`}
          <span class="grow"></span>
          ${routes.length ? html`<button class="btn btn-primary" data-print>Print ${sel.length ? 'selected' : dayLabel || 'all'}</button>` : ''}
        </div>
        <div id="routes-card-slot"></div>
        ${routes.length
          ? html`<div class="table-wrap">
              <table class="grid routes" aria-label="Routes" aria-rowcount="${routes.length}">
                <thead><tr>
                  <th class="col-check"><input type="checkbox" data-select-all ${sel.length && sel.length === routes.length ? raw('checked') : ''} aria-label="Select all routes" /></th>
                  <th>Route</th><th class="col-area">Area</th><th>Driver</th>
                  <th class="col-num">Stops</th><th class="col-num col-households">Households</th>
                  <th class="col-num col-regular">Regular</th><th class="col-num col-special">Special</th><th class="col-status">Status</th>
                </tr></thead>
                <tbody>${routes.map((r, i) => routeRow(r, i, routes))}</tbody>
                <tfoot>
                  ${state.day === 'all' && days.length > 1
                    ? html`${days.map((d) => footRow(d.label, plural(d.routes, 'route'), routes.filter((r) => r.day === d.label)))}${footRow('Total', plural(routes.length, 'route'), routes, 'total')}`
                    : footRow(state.day === 'all' ? 'Total' : state.day, plural(routes.length, 'route'), routes, 'total')}
                </tfoot>
              </table>
            </div>`
          : ''}
      </div>`,
  );

  if (shouldShowRoutesCard()) renderRoutesCard(main.querySelector('#routes-card-slot'), app);
  wire(main, app, routes, printTarget);
}

function wire(main, app, routes, printTarget) {
  const tbody = main.querySelector('tbody');
  const rerender = (focusId) => {
    recompute();
    app.render();
    if (focusId) main.querySelector(`tr[data-route="${CSS.escape(focusId)}"]`)?.focus();
  };

  main.querySelectorAll('[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      state.day = b.dataset.day;
      state.selected = new Set();
      local.saveUi({ day: state.day });
      app.render();
      main.querySelector(`[data-day="${CSS.escape(state.day)}"]`)?.focus();
    }),
  );
  main.querySelector('[data-print]')?.addEventListener('click', () => printRoutes(printTarget));
  main.querySelector('[data-select-all]')?.addEventListener('change', (e) => {
    state.selected = e.target.checked ? new Set(routes.map((r) => r.id)) : new Set();
    app.render();
  });
  main.querySelectorAll('[data-bulk]').forEach((b) =>
    b.addEventListener('click', () => {
      const sel = routes.filter((r) => state.selected.has(r.id));
      const what = b.dataset.bulk;
      if (what === 'print') printRoutes(sel);
      if (what === 'copy') copyText(sel.map((r) => driverMessage(r, state.drivers.find((d) => d.id === r.driverId), sheetDate(r), checkinLink(r))).join('\n\n'), `Copied ${plural(sel.length, 'message')}.`);
      if (what === 'clear') {
        const before = { ...state.weekAssign.byRoute };
        setWeekAssign({ ...before, ...Object.fromEntries(sel.map((r) => [r.id, null])) });
        rerender();
        toast(`Cleared ${plural(sel.length, 'driver')}.`, { action: { label: 'Undo', onClick: () => (setWeekAssign(before), rerender()) } });
      }
      if (what === 'swap') {
        const before = { ...state.weekAssign.byRoute };
        setWeekAssign(swap(before, sel[0].id, sel[1].id));
        rerender();
        toast(`Swapped drivers on ${routeParts(sel[0].name).code} and ${routeParts(sel[1].name).code} (this week only).`, { action: { label: 'Undo', onClick: () => (setWeekAssign(before), rerender()) } });
      }
      if (what === 'none') {
        state.selected = new Set();
        app.render();
      }
    }),
  );

  if (!tbody) return;

  tbody.addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-route]');
    if (!tr) return;
    const id = tr.dataset.route;
    const promoteBtn = e.target.closest('[data-promote]');
    const driverBtn = e.target.closest('[data-driver]');
    if (e.target.closest('[data-select]')) {
      if (e.target.checked) state.selected.add(id);
      else state.selected.delete(id);
      app.render();
      main.querySelector(`tr[data-route="${CSS.escape(id)}"]`)?.focus();
    } else if (promoteBtn) {
      const r = state.routes.find((x) => x.id === id);
      const before = state.drivers;
      state.drivers = promote(state.drivers, r.driverId, r);
      saveDrivers();
      rerender(id);
      toast(`${routeParts(r.name).code} is now ${driverName(r.driverId)}'s usual route.`, { action: { label: 'Undo', onClick: () => ((state.drivers = before), saveDrivers(), rerender(id)) } });
    } else if (driverBtn) {
      pickDriver(driverBtn, id, app, rerender);
    } else {
      app.openRoute(id);
    }
  });

  tbody.addEventListener('keydown', (e) => {
    const tr = e.target.closest('tr[data-route]');
    if (!tr || e.target !== tr) return;
    const rows = [...tbody.querySelectorAll('tr[data-route]')];
    const i = rows.indexOf(tr);
    const move = (j) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, j))];
      rows.forEach((r) => r.setAttribute('tabindex', '-1'));
      next.setAttribute('tabindex', '0');
      next.focus();
      next.scrollIntoView({ block: 'nearest' });
      if (state.panelRoute) app.openRoute(next.dataset.route); // the panel follows the keyboard
    };
    if (e.key === 'ArrowDown' || e.key === 'j') move(i + 1);
    else if (e.key === 'ArrowUp' || e.key === 'k') move(i - 1);
    else if (e.key === 'Home') move(0);
    else if (e.key === 'End') move(rows.length - 1);
    else if (e.key === 'Enter') app.openRoute(tr.dataset.route);
    else if (e.key === ' ') {
      const id = tr.dataset.route;
      if (state.selected.has(id)) state.selected.delete(id);
      else state.selected.add(id);
      app.render();
      main.querySelector(`tr[data-route="${CSS.escape(id)}"]`)?.focus();
    } else if (e.key === 'd') {
      pickDriver(tr.querySelector('[data-driver]'), tr.dataset.route, app, rerender);
    } else return;
    e.preventDefault();
  });
}

/** Open the driver picker for a route. Changes apply to this week only. */
export function pickDriver(anchor, routeId, app, rerender) {
  const r = state.routes.find((x) => x.id === routeId);
  // Who drove most of these doors last time (route memory): suggested even below the auto-fill share.
  const best = bestLikeness(r, state.drivers, state.profiles);
  const like = (d) => {
    const l = likeness(r, d, state.profiles.get(d.id));
    return l && (l.ratio >= MATCH_SHARE || best?.driver.id === d.id) ? l : null;
  };
  const options = [...state.drivers]
    .sort((a, b) => Number(isUsual(b, r)) - Number(isUsual(a, r)) || (like(b)?.shared ?? 0) - (like(a)?.shared ?? 0) || a.name.localeCompare(b.name))
    .map((d) => {
      const busy = state.routes.filter((x) => x.id !== routeId && x.day === r.day && x.driverId === d.id).map((x) => routeParts(x.name).code);
      const l = like(d);
      const hint = isUsual(d, r) ? 'usual' : [l && `${l.shared} of ${l.total} stops like last time`, busy.length && `on ${busy.join(', ')}`].filter(Boolean).join(' · ');
      return { id: d.id, label: d.name || '(no name)', hint };
    });
  const before = { ...state.weekAssign.byRoute };
  const undo = () => (setWeekAssign(before), rerender(routeId));
  openPicker(anchor, {
    options,
    current: r.driverId,
    onPick: (id) => {
      if (id === r.driverId) return anchor.closest('tr')?.focus();
      setRouteDriver(routeId, id);
      rerender(routeId);
    },
    onCreate: (name) => {
      const d = newDriver(name, newId('d_'));
      state.drivers = [...state.drivers, d];
      saveDrivers();
      setRouteDriver(routeId, d.id);
      rerender(routeId);
      toast(`Added ${d.name} to Drivers.`, { action: { label: 'Undo', onClick: () => ((state.drivers = state.drivers.filter((x) => x.id !== d.id)), saveDrivers(), undo()) } });
    },
  });
}
