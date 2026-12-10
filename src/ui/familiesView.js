// New families: preview a prospective family's route and day without adding
// them to any route, then activate them after the call so their first
// deliveries are flagged for a welcome packet. See lib/newFamilies.js.
//
// Privacy: only the street address (no unit, no name) goes to the map search,
// the same rule as everywhere else. The activated list stays in this browser.

import { state, recompute, routeDays, weekId, hasWeek, saveFamilies } from '../state.js';
import { parseProspect, fitRoutes, activate, familyStatus, matchStops } from '../lib/newFamilies.js';
import { pointOf } from '../lib/makeRoutes.js';
import { routeParts } from '../lib/routes.js';
import { formatDistance } from '../lib/geo.js';
import { dayShort } from '../lib/drivers.js';
import { findAddress, findMany } from '../services/geocode.js';
import { newId } from '../store/db.js';
import { html, raw, mount, plural, toast } from './dom.js';

// The preview in progress (kept while switching views; never saved).
const preview = { text: '', day: 'any', prospect: null, point: undefined, looking: false, error: '' };
// Looking up this week's household addresses on the map (once; cached for later weeks).
const mapping = { running: false, done: 0, total: 0, stop: false };

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '');
const codeOf = (route) => routeParts(route.name).code;

function reasonText(o) {
  const at = `stop ${o.near.number}${o.near.street ? ` (${o.near.street})` : ''}`;
  if (o.kind === 'same-address') return o.count > 1 ? `Same address as ${at} and ${o.count - 1} more` : `Same address as ${at}`;
  if (o.kind === 'nearest') return `${formatDistance(o.meters)} from ${at}`;
  return `Same street as ${at}${o.count > 1 ? ` and ${o.count - 1} more` : ''}`;
}

function unmappedStops() {
  return state.stops.filter((s) => s.key && !pointOf(s, state.lookups));
}

function fitSection() {
  const p = preview.prospect;
  if (!p) return '';
  if (!hasWeek()) return html`<p class="muted">Load this week's file to see which routes this address would fit.</p>`;
  const fit = fitRoutes(p, preview.point, state.routes, state.lookups);
  const days = fit.days.filter((d) => preview.day === 'any' || d.day === preview.day);
  const coverage = fit.total ? fit.mapped / fit.total : 0;
  const left = new Set(unmappedStops().map((s) => s.key)).size;
  const where = `${p.street}${p.unit ? `, ${p.unit}` : ''}${p.city ? `, ${p.city}` : ''}`;
  return html`<section class="fam-result" aria-live="polite">
    <div class="fam-result-head">
      <strong>${where}</strong>
      <span class="muted small">${
        preview.looking ? 'Looking it up on the map…' : preview.point ? 'Found on the map' : preview.point === null ? "Not found on the map: matching by street only" : ''
      }</span>
    </div>
    ${preview.error ? html`<p class="warn-text">${preview.error}</p>` : ''}
    ${preview.point && coverage < 0.9
      ? html`<div class="fam-note">
          <span>${fit.mapped
            ? `Only ${fit.mapped} of this week's ${fit.total} households are on the map, so a nearer route may be missed.`
            : `None of this week's ${fit.total} households are on the map yet, so routes are matched by street, not distance.`}
          ${mapping.running
            ? html`Looking up <span data-map-progress>${mapping.done}</span> of ${mapping.total} street addresses…`
            : html`Putting them on the map means looking up ${plural(left, 'street address', 'street addresses')} (a building counts once). That takes about ${Math.max(1, Math.round(left / 55))} min the first time; later weeks reuse the answers. Only street addresses are sent.`}</span>
          ${mapping.running ? html`<button class="btn btn-small" data-map-stop>Stop</button>` : html`<button class="btn btn-small" data-map-all>Map this week's routes</button>`}
        </div>`
      : ''}
    ${days.length
      ? html`<table class="grid fam-fit" aria-label="Routes this address would fit">
          <thead><tr><th>Day</th><th>Route</th><th>Why</th><th class="num">Households</th><th class="num">Bags</th><th></th></tr></thead>
          <tbody>${days.map((d) =>
            d.options.map(
              (o, i) => html`<tr class="${i === 0 ? 'best' : 'alt'}">
                <td>${i === 0 ? d.day || 'No day' : ''}</td>
                <td><strong>${codeOf(o.route)}</strong> <span class="muted">${routeParts(o.route.name).area}</span>${i === 0 ? html` <span class="badge badge-ok">Best fit</span>` : ''}</td>
                <td>${reasonText(o)}</td>
                <td class="num">${o.route.households}</td>
                <td class="num">${o.route.bags}</td>
                <td class="num"><button class="btn btn-small ${i === 0 ? 'btn-outline' : 'btn-quiet'}" data-activate="${o.route.id}">Activate on ${codeOf(o.route)}</button></td>
              </tr>`,
            ),
          )}</tbody>
        </table>`
      : html`<p class="muted">${preview.looking ? '' : preview.point ? 'No route goes near this address on that day.' : 'No route has this street. Try the map: add the town, or map this week’s routes.'}</p>`}
    <p class="fam-safe small">Previewing adds no one to a route: this week's ${plural(state.routes.length, 'route')} and sheets are unchanged. Tell the family their day, and activate them after the call.</p>
    <div class="row"><button class="btn btn-quiet btn-small" data-activate="">Activate without a route</button><button class="btn btn-quiet btn-small" data-clear>Clear</button></div>
  </section>`;
}

function familyRow(f) {
  const st = familyStatus(f, weekId(), state.families.flagWeeks);
  const route = st.kind === 'flagged' || st.kind === 'done' ? state.routes.find((r) => r.stops.some((s) => s.familyId === f.id)) : null;
  const stop = route?.stops.find((s) => s.familyId === f.id); // route stops carry the stop number
  return html`<tr data-id="${f.id}">
    <td>${f.street}${f.unit ? `, ${f.unit}` : ''}<div class="muted small">${f.city}</div></td>
    <td>${f.route ? html`<strong>${f.route}</strong>` : ''}${f.day ? ` ${dayShort(f.day)}` : ''}${!f.route && !f.day ? html`<span class="muted">-</span>` : ''}</td>
    <td>${fmtDate(f.activatedAt)}</td>
    <td><span class="badge ${st.kind === 'flagged' ? 'badge-warn' : st.kind === 'waiting' ? 'badge-plain' : 'badge-ok'}">${st.text}</span>
      ${route ? html` <button class="link-btn" data-open="${route.id}" data-stop="${stop.id}">${codeOf(route)} stop ${stop.number}</button>` : ''}
      ${route && f.route && codeOf(route) !== f.route ? html`<div class="warn-text small">On ${codeOf(route)}, not ${f.route} as previewed</div>` : ''}</td>
    <td class="num"><button class="btn btn-quiet btn-small" data-remove="${f.id}" aria-label="Remove">Remove</button></td>
  </tr>`;
}

export function renderFamilies(main, app) {
  const days = routeDays();
  const list = [...state.families.list].sort((a, b) => String(b.activatedAt).localeCompare(String(a.activatedAt)));
  mount(
    main,
    html`<div class="view families">
      <div class="view-head"><h1>New families</h1><span class="status-line">${list.length ? plural(list.length, 'activated family', 'activated families') : ''}</span></div>

      <h2 class="fam-h">Preview a route</h2>
      <form class="fam-form" data-preview>
        <input class="input" id="fam-addr" name="addr" autocomplete="off" placeholder="Street address, apt, town (e.g. 300 Meadowlark Ln, Apt C104, Chapel Hill)" value="${preview.text}" aria-label="Address of the new family" />
        <select class="input" name="day" aria-label="Delivery day">
          <option value="any">Any day</option>
          ${days.map((d) => html`<option value="${d.label}" ${preview.day === d.label ? raw('selected') : ''}>${d.label}</option>`)}
        </select>
        <button class="btn btn-primary" type="submit" ${preview.looking ? raw('disabled') : ''}>Preview route</button>
      </form>
      <p class="muted small">Only the street address is looked up on the map. The apartment number and anything about the family stay in this browser.</p>
      ${fitSection()}

      <h2 class="fam-h">Activated families</h2>
      <p class="muted small">When an activated family's address first appears in a weekly file, their stop is flagged <strong>New family · Welcome packet: [language]</strong> on the printed sheet, the route panel and the driver's phone.</p>
      ${list.length
        ? html`<div class="table-wrap"><table class="grid fam-list" aria-label="Activated families">
            <thead><tr><th>Address</th><th>Told family</th><th>Activated</th><th>This week</th><th></th></tr></thead>
            <tbody>${list.map(familyRow)}</tbody>
          </table></div>`
        : html`<p class="muted">None yet. Preview an address above, then activate it.</p>`}
      <label class="fam-setting">Keep the welcome-packet flag on for
        <select class="input" data-flag-weeks aria-label="Deliveries to flag">
          ${[1, 2, 3, 4].map((n) => html`<option value="${n}" ${state.families.flagWeeks === n ? raw('selected') : ''}>${plural(n, 'delivery', 'deliveries')}</option>`)}
        </select>
      </label>
    </div>`,
  );

  const form = main.querySelector('[data-preview]');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    preview.text = form.addr.value.trim();
    preview.day = form.day.value;
    const p = parseProspect(preview.text);
    if (!p.street) {
      toast('Type a street address, like 300 Meadowlark Ln, Chapel Hill.');
      return;
    }
    Object.assign(preview, { prospect: p, point: undefined, looking: true, error: '' });
    app.render();
    try {
      preview.point = await findAddress({ street: p.street, city: p.city, zip: p.zip });
    } catch (err) {
      preview.point = null;
      preview.error = err.message || String(err);
    }
    preview.looking = false;
    if (state.view === 'families') app.render();
  });
  form.addr.addEventListener('input', () => {
    preview.text = form.addr.value;
  });
  form.day.addEventListener('change', () => {
    preview.day = form.day.value;
    if (preview.prospect) app.render();
  });

  main.querySelectorAll('[data-activate]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = preview.prospect;
      if (!p) return;
      if (state.families.list.some((f) => f.door === p.door)) {
        toast('This address is already activated.');
        return;
      }
      const route = state.routes.find((r) => r.id === b.dataset.activate);
      const fam = activate(p, { id: newId(), route: route ? codeOf(route) : null, day: route?.day || '' });
      state.families = { ...state.families, list: [...state.families.list, fam] };
      saveFamilies();
      recompute();
      const already = matchStops(state.stops, [fam]).size;
      Object.assign(preview, { text: '', prospect: null, point: undefined, error: '' });
      app.render();
      toast(
        already
          ? `Activated. This address is already in this week's file, so its stop is flagged now.`
          : `Activated${route ? ` for ${codeOf(route)} on ${route.day}` : ''}. Add them in TABLE's system as usual; their first delivery will be flagged.`,
      );
    }),
  );
  main.querySelector('[data-clear]')?.addEventListener('click', () => {
    Object.assign(preview, { text: '', prospect: null, point: undefined, error: '' });
    app.render();
  });

  main.querySelector('[data-map-all]')?.addEventListener('click', () => mapRoutes(app));
  main.querySelector('[data-map-stop]')?.addEventListener('click', () => {
    mapping.stop = true;
  });

  main.querySelectorAll('[data-remove]').forEach((b) =>
    b.addEventListener('click', () => {
      const removed = state.families.list.find((f) => f.id === b.dataset.remove);
      state.families = { ...state.families, list: state.families.list.filter((f) => f !== removed) };
      saveFamilies();
      recompute();
      app.render();
      toast('Removed from the new-families list.', {
        action: {
          label: 'Undo',
          onClick: () => {
            state.families = { ...state.families, list: [...state.families.list, removed] };
            saveFamilies();
            recompute();
            app.render();
          },
        },
      });
    }),
  );
  main.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => app.openRoute(b.dataset.open, { stopId: b.dataset.stop })));
  main.querySelector('[data-flag-weeks]').addEventListener('change', (e) => {
    state.families = { ...state.families, flagWeeks: Number(e.target.value) };
    saveFamilies();
    recompute();
    app.render();
  });
}

/** Look up every household address on this week's routes (street only, one per second, cached). */
async function mapRoutes(app) {
  if (mapping.running) return;
  const todo = unmappedStops();
  Object.assign(mapping, { running: true, done: 0, total: new Set(todo.map((s) => s.key)).size, stop: false });
  app.render();
  try {
    const { points } = await findMany(todo, {
      shouldContinue: () => !mapping.stop,
      onProgress: (done) => {
        mapping.done = done;
        // Update the count in place so typing in the form isn't interrupted.
        const el = document.querySelector('[data-map-progress]');
        if (el) el.textContent = String(done);
        else app.setStatus(`Mapping routes: ${done} of ${mapping.total}`);
      },
    });
    for (const [k, p] of points) state.lookups.set(k, p);
  } catch (err) {
    toast(err.message || String(err));
  }
  mapping.running = false;
  app.setStatus('');
  recompute();
  if (state.view === 'families') app.render();
}
