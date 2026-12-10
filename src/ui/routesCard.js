// The "Make routes" card on Review, shown when the weekly file has no routes
// (TABLE's workbook often doesn't). One click groups every household into
// routes: start at TABLE, at most 30 bags, under 2 hours, no drive back.
// When earlier weeks' routes are remembered (lib/stableRoutes.js), the default
// is to keep them: same routes, same order, new households added where they
// fit. "Make all routes fresh" re-solves everything.

import { state, recompute, memoryKey } from '../state.js';
import { build } from '../lib/routing.js';
import { routingGroups, assignmentsFrom, DEFAULT_RULES, formatMinutes } from '../lib/makeRoutes.js';
import { doorKey } from '../lib/addressBook.js';
import { routeParts } from '../lib/routes.js';
import { keepRoutes, pickSource, deliveryWeek, rememberedNames, flagRoutes, absorb, absorbAssignments, householdsOf, rebuildAssignments } from '../lib/stableRoutes.js';
import { findMany } from '../services/geocode.js';
import { setSetting } from '../store/db.js';
import { html, raw, mount, icons, plural, openModal, toast } from './dom.js';
import { openPinMap } from './pinMap.js';

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
let busy = false;
let lastKeep = null; // { key, summary }: what changed the last time routes were kept (this file only)

/** Households to route, with the delivery day from the file (not from earlier made routes). */
function routable() {
  const base = new Map(state.baseStops.map((s) => [s.id, s]));
  return state.stops.map((s) => ({ ...s, day: base.get(s.id).day, dayOrder: base.get(s.id).dayOrder }));
}

/** Run the search in a Web Worker; fall back to this thread if workers aren't available. */
function runOffThread(message, here) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      worker = new Worker(new URL('../lib/routeWorker.js', import.meta.url), { type: 'module' });
    } catch {
      resolve(here());
      return;
    }
    worker.onmessage = (e) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      e.preventDefault();
      worker.terminate();
      try {
        resolve(here());
      } catch (err) {
        reject(err);
      }
    };
    worker.postMessage(message);
  });
}
const buildOffThread = (households, opts) => runOffThread({ households, opts }, () => build(households, opts));
const keepOffThread = (input) => runOffThread({ task: 'keep', input }, () => keepRoutes(input));

/** Only what keeping routes needs (no names, phones or notes go to the worker). */
const slim = (s) => ({
  id: s.id,
  key: s.key,
  unit: s.unit,
  street: s.street,
  city: s.city,
  day: s.day,
  dayOrder: s.dayOrder,
  bags: s.bags,
  lat: s.lat,
  lng: s.lng,
  fileIndex: s.fileIndex,
  place: s.place ? { kind: s.place.kind, lat: s.place.lat, lng: s.place.lng } : null,
});

/** The remembered week to keep routes from, or null. */
const sourceFor = (stops) => pickSource(state.routeMemory, stops, memoryKey());
const weekText = (week) => new Date(`${week}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
const keepLabel = (src) => (src.entry.week === deliveryWeek(state.uploadedAt) ? "Keep this week's routes" : "Keep last week's routes");

export function shouldShowRoutesCard() {
  return !state.fileHasRoutes && state.baseStops.length > 0;
}

export function renderRoutesCard(slot, app) {
  const stops = routable();
  const groups = routingGroups(stops, state.lookups);
  const fileDays = groups.fileDays;
  const waiting = state.waiting.length;
  const r = state.rules;
  const made = state.routesMadeAt && !waiting;
  const src = sourceFor(stops);
  const own = src && src.entry.key === memoryKey();
  const kept = lastKeep?.key === memoryKey() && state.routesMadeAt ? lastKeep.summary : null;
  const showKeep = Boolean(src) && !kept && !(own && state.routesMadeAt);
  // No map point: can't be routed, unless keeping puts the household back on its remembered route.
  const rememberedDoors = src && !state.routesMadeAt ? new Set(src.entry.routes.flatMap((x) => x.doors)) : null;
  const missing = groups.missing.filter((s) => !s.route && !rememberedDoors?.has(doorKey(s)));
  const limits = `start at TABLE, carry at most ${r.maxBags} bags and take under ${r.maxMinutes / 60} hours, with no drive back`;
  const freshLabel = state.routeMemory.entries.length ? 'Make all routes fresh' : made ? 'Make routes again' : 'Make routes';

  mount(
    slot,
    html`
      <section class="card make-routes" id="make-routes" aria-labelledby="mr-title">
        <div class="mr-head">
          <div>
            <h2 id="mr-title">${made ? (kept ? 'Routes are kept from last time' : 'Routes are made') : 'Make routes'}</h2>
            <p class="muted">
              ${made
                ? `${plural(state.routes.length, 'route')} ${kept ? 'ready' : 'made'} at ${state.routesMadeAt.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Each starts at TABLE, carries at most ${r.maxBags} bags and takes under ${r.maxMinutes / 60} hours, with no drive back.`
                : src
                  ? `This file has no routes. The app remembers the routes from the week of ${weekText(src.entry.week)}, and ${plural(src.shared, 'household')} in this file ${src.shared === 1 ? 'was' : 'were'} on them. Keeping them leaves every household on its route in the same order, and adds new households where they add the least driving. Routes ${limits}.`
                  : `This file has no routes. The app can group ${plural(stops.length, 'household')} into routes that ${limits}.`}
            </p>
          </div>
          <div class="mr-buttons">
            ${showKeep ? html`<button class="btn ${made ? 'btn-outline' : 'btn-primary'}" data-keep ${busy ? raw('disabled') : ''}>${keepLabel(src)}</button>` : ''}
            <button class="btn ${made || showKeep ? 'btn-outline' : 'btn-primary'}" data-make ${busy ? raw('disabled') : ''}>${freshLabel}</button>
          </div>
        </div>
        <p class="mr-status" role="status" aria-live="polite" id="mr-status"></p>
        ${kept ? summaryBlock(kept) : ''}
        ${state.routesMadeAt ? flagsBlock(kept) : ''}

        ${missing.length
          ? html`<div class="mr-missing">
              <p><strong>${raw(icons.pin)} ${plural(missing.length, 'household')} ${missing.length === 1 ? 'has' : 'have'} no spot on the map yet</strong>, so ${missing.length === 1 ? 'it' : 'they'} can't go on a route.
                ${missing.length < stops.length ? 'The others can be routed now.' : ''}</p>
              <div class="mr-actions">
                <button class="btn btn-outline btn-small" data-find>Find ${missing.length === 1 ? 'it' : `these ${missing.length}`} on the map…</button>
                <button class="link-btn small" data-show-missing>Or pin them one by one</button>
              </div>
              <ul class="place-list mr-missing-list" hidden>
                ${missing.slice(0, 50).map(
                  (s) => html`<li><span><strong>${s.street}</strong>${s.unit ? ` · Apt ${s.unit}` : ''} <span class="muted small">${s.city}</span></span><button class="btn btn-outline btn-small" data-pin="${s.id}">Pin on map</button></li>`,
                )}
              </ul>
            </div>`
          : ''}

        <details class="more">
          <summary>Route rules</summary>
          <div class="mr-rules">
            <p class="small muted">Routes start at <strong>${r.depot.label}</strong>. Drive times are estimates from distance (no outside service), so check new routes against what drivers know.</p>
            <label class="field"><span>Most bags per car</span><input type="number" min="1" max="200" data-rule="maxBags" value="${r.maxBags}" /></label>
            <label class="field"><span>Longest route (minutes)</span><input type="number" min="15" max="600" step="5" data-rule="maxMinutes" value="${r.maxMinutes}" /></label>
            <label class="field"><span>Most stops per route (0 = no limit, 10 fits one Maps link)</span><input type="number" min="0" max="100" data-rule="maxStops" value="${r.maxStops || 0}" /></label>
            <label class="field"><span>Minutes at each door</span><input type="number" min="0" max="30" data-rule="stopMinutes" value="${r.stopMinutes}" /></label>
            ${fileDays
              ? html`<p class="small muted">The file gives each household a delivery day, so routes are made within each day.</p>`
              : html`<fieldset class="mr-days"><legend>Delivery days to spread routes over</legend>
                  ${WEEKDAYS.map((d) => html`<label><input type="checkbox" data-rule-day="${d}" ${r.days.includes(d) ? raw('checked') : ''} /> ${d}</label>`)}
                </fieldset>`}
            <button class="link-btn small" data-reset-rules>Reset to TABLE's rules</button>
          </div>
        </details>
      </section>`,
  );

  const status = slot.querySelector('#mr-status');
  slot.querySelector('[data-make]').addEventListener('click', () => make(app, status, Boolean(src)));
  slot.querySelector('[data-keep]')?.addEventListener('click', () => keep(app, status));
  slot.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => app.openRoute(b.dataset.open)));
  slot.querySelectorAll('[data-rebuild]').forEach((b) => b.addEventListener('click', () => rebuild(app, b.dataset.rebuild)));
  slot.querySelectorAll('[data-absorb]').forEach((b) => b.addEventListener('click', () => moveAll(app, b.dataset.absorb, b.dataset.into)));
  slot.querySelector('[data-find]')?.addEventListener('click', () => confirmFind(app, missing));
  slot.querySelector('[data-show-missing]')?.addEventListener('click', () => {
    const list = slot.querySelector('.mr-missing-list');
    list.hidden = !list.hidden;
  });
  slot.querySelectorAll('[data-pin]').forEach((b) => b.addEventListener('click', () => openPinMap(app, missing.find((s) => s.id === b.dataset.pin))));

  const saveRules = async (rules) => {
    state.rules = rules;
    await setSetting('routeRules', rules).catch(() => {});
    recompute();
    app.render();
    document.querySelector('#make-routes details').open = true;
  };
  slot.querySelectorAll('[data-rule]').forEach((input) =>
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (Number.isFinite(v) && v >= Number(input.min)) saveRules({ ...state.rules, [input.dataset.rule]: v });
    }),
  );
  slot.querySelectorAll("[data-rule-day]").forEach((box) =>
    box.addEventListener('change', () => {
      const days = WEEKDAYS.filter((d) => (d === box.dataset.ruleDay ? box.checked : state.rules.days.includes(d)));
      saveRules({ ...state.rules, days });
    }),
  );
  slot.querySelector('[data-reset-rules]').addEventListener('click', () => saveRules(DEFAULT_RULES));
}

/** Disable the card's buttons while routes are being made; returns a function that turns them back on. */
function hold() {
  busy = true;
  const buttons = [...document.querySelectorAll('#make-routes .mr-buttons button')];
  buttons.forEach((b) => (b.disabled = true));
  return () => {
    busy = false;
    buttons.forEach((b) => b.isConnected && (b.disabled = false));
  };
}

/** Put new route assignments in place, with Undo back to what was there. */
function apply(app, assignments, message, keepSummary = null) {
  const before = { assignments: state.assignments, at: state.routesMadeAt, keep: lastKeep };
  lastKeep = keepSummary && { key: memoryKey(), summary: keepSummary };
  state.assignments = assignments;
  state.routesMadeAt = new Date();
  recompute();
  app.persist();
  app.render();
  const undo = () => {
    state.assignments = before.assignments;
    state.routesMadeAt = before.at;
    lastKeep = before.keep;
    recompute();
    app.persist();
    app.render();
  };
  toast(message, before.at ? { action: { label: 'Undo', onClick: undo } } : undefined);
}

/** Every household routed from scratch (the routes can all change). */
async function make(app, status, remembered) {
  if (busy) return;
  const stops = routable();
  const { groups, missing, fileDays } = routingGroups(stops, state.lookups);
  if (!groups.length) {
    status.textContent = 'No household has a spot on the map yet. Find them on the map first.';
    return;
  }
  if (!fileDays && !state.rules.days.length) {
    status.textContent = 'Tick at least one delivery day under Route rules.';
    return;
  }
  if (remembered && !confirm('Make every route fresh? Households can move to other routes and route numbers can change, so drivers may get a different area. Use this when TABLE wants all routes redone.')) return;
  if (!remembered && state.routesMadeAt && !confirm('Make all the routes again from scratch?')) return;

  const release = hold();
  const results = [];
  try {
    for (const g of groups) {
      status.textContent = `Making ${g.day ? `${g.day} ` : ''}routes for ${plural(g.households.length, 'household')}…`;
      results.push(await buildOffThread(g.households, { ...state.rules, seed: 1 }));
    }
  } catch (err) {
    status.textContent = `Making routes didn't work: ${err.message}`;
    return;
  } finally {
    release();
  }
  const assignments = assignmentsFrom(groups, results, state.rules, state.lookups);
  apply(app, assignments, `Made ${plural(new Set([...assignments.values()].map((a) => `${a.day}|${a.route}`)).size, 'route')} for ${plural(assignments.size, 'household')}.${missing.length ? ` ${missing.length} still need a spot on the map.` : ''}`);
}

/** Keep the remembered routes: same names, days and order; new households added where they fit. */
async function keep(app, status) {
  if (busy) return;
  const stops = routable();
  const src = sourceFor(stops);
  if (!src) {
    status.textContent = 'There are no earlier routes for these households. Make routes instead.';
    return;
  }
  const release = hold();
  status.textContent = `Keeping the routes from the week of ${weekText(src.entry.week)}…`;
  let res;
  try {
    res = await keepOffThread({ stops: stops.map(slim), remembered: src.entry, rules: state.rules, lookups: state.lookups, avoid: rememberedNames(state.routeMemory) });
  } catch (err) {
    status.textContent = `Keeping routes didn't work: ${err.message}`;
    return;
  } finally {
    release();
  }
  const t = res.summary.totals;
  apply(
    app,
    res.assignments,
    `Kept ${plural(res.summary.routes.length - t.newRoutes, 'route')}. ${plural(t.kept, 'household')} stayed on ${t.kept === 1 ? 'its' : 'their'} route.${t.missing ? ` ${t.missing} still need a spot on the map.` : ''}`,
    res.summary,
  );
}

const code = (name) => routeParts(name).code;
const routeIdOf = (x) => (x.day ? `${x.day}|${x.name}` : x.name);

/** What changed since the remembered week: totals, then one line per changed route. */
function summaryBlock(sum) {
  const t = sum.totals;
  const changed = sum.routes.filter((x) => x.isNew || x.added || x.gone || x.movedOut);
  const parts = [
    t.added ? `${plural(t.added, 'new household')} added to ${t.added === 1 ? 'a route' : 'routes'}` : '',
    t.moved ? `${t.moved} moved to ${t.moved === 1 ? 'its' : 'their'} new delivery day` : '',
    t.gone ? `${t.gone} gone` : '',
    t.newRoutes ? `${plural(t.newRoutes, 'new route')} for ${plural(t.inNewRoutes, 'household')} that fit nowhere else` : '',
    t.missing ? `${t.missing} not placed (no spot on the map)` : '',
  ].filter(Boolean);
  return html`<div class="mr-summary">
    <p><strong>${t.kept} of ${plural(t.households, 'household')} stayed on the same route, in the same order.</strong> ${parts.length ? `${parts.join(', ')}.` : 'Nothing else changed.'}</p>
    ${changed.length || sum.emptied.length
      ? html`<ul class="mr-changes">
          ${changed.map(
            (x) => html`<li><button class="link-btn" data-open="${routeIdOf(x)}">${dayTag(x)}${code(x.name)}</button>
              <span class="muted">${x.isNew
                ? `new route, ${plural(x.households, 'household')}`
                : [x.added && `+${x.added} new`, x.gone && `-${x.gone} gone`, x.movedOut && `${x.movedOut} to another day`].filter(Boolean).join(', ')}</span></li>`,
          )}
          ${sum.emptied.map((x) => html`<li><strong>${dayTag(x)}${code(x.name)}</strong> <span class="muted">no households left, so it isn't on the list this week</span></li>`)}
        </ul>`
      : ''}
  </div>`;
}
const dayTag = (x) => (x.day && !code(x.name).startsWith(x.day.slice(0, 3)) ? `${x.day.slice(0, 3)} ` : '');

/** Routes to look at: over a limit, or nearly empty after households left. Never changed without a click. */
function flagsBlock(kept) {
  const flags = flagRoutes(state.routes, state.rules, state.lookups, new Set(kept?.lost || []));
  if (!flags.length) return '';
  const r = state.rules;
  return html`<ul class="mr-flags">
    ${flags.map((f) =>
      f.kind === 'over'
        ? html`<li><span><strong>${dayTag(f)}${code(f.name)}</strong> is over the limits now: ${[f.over.bags && `${f.bags} bags (most ${r.maxBags})`, f.over.minutes && `about ${formatMinutes(f.minutes)}`, f.over.stops && `${f.households} stops (most ${r.maxStops})`].filter(Boolean).join(', ')}.
            Rebuild just this route, or move a stop to another route.</span>
            <span class="mr-actions"><button class="btn btn-outline btn-small" data-rebuild="${f.id}">Rebuild this route</button><button class="link-btn small" data-open="${f.id}">Open route</button></span></li>`
        : html`<li><span><strong>${dayTag(f)}${code(f.name)}</strong> has only ${plural(f.households, 'household')} left (${plural(f.bags, 'bag')}). ${f.into ? `${f.households === 1 ? 'It fits' : 'They fit'} on ${code(f.into.name)}.` : `No other route that day has room for ${f.households === 1 ? 'it' : 'them all'} as is.`}</span>
            <span class="mr-actions">${f.into ? html`<button class="btn btn-outline btn-small" data-absorb="${f.id}" data-into="${f.into.id}">Move ${f.households === 1 ? 'it' : 'them'} to ${code(f.into.name)}</button>` : ''}<button class="link-btn small" data-open="${f.id}">Open route</button></span></li>`,
    )}
  </ul>`;
}

/** Re-solve one route that broke a limit. It keeps its name; any extra route gets a new number. */
function rebuild(app, id) {
  const route = state.routes.find((x) => x.id === id);
  if (!route) return;
  const households = householdsOf(route.stops, state.lookups);
  if (!households) {
    toast(`Some stops on ${code(route.name)} have no spot on the map, so it can't be rebuilt. Move a stop instead.`);
    return;
  }
  const solved = build(households, { ...state.rules, seed: 1 });
  const before = new Map(state.assignments);
  const avoid = [...rememberedNames(state.routeMemory), ...state.routes.map((x) => x.name)];
  for (const [k, v] of rebuildAssignments(route, solved, avoid)) state.assignments.set(k, v);
  recompute();
  app.persist();
  app.render();
  toast(solved.routes.length > 1 ? `Split ${code(route.name)} into ${solved.routes.length} routes.` : `Rebuilt ${code(route.name)}.`, {
    action: { label: 'Undo', onClick: () => ((state.assignments = before), recompute(), app.persist(), app.render()) },
  });
}

/** Move every household of a nearly empty route onto the suggested route. */
function moveAll(app, fromId, intoId) {
  const from = state.routes.find((x) => x.id === fromId);
  const into = state.routes.find((x) => x.id === intoId);
  const plan = from && into && absorb(from.stops, into, state.rules, state.lookups);
  if (!plan) {
    toast("They don't fit there any more.");
    return;
  }
  const before = new Map(state.assignments);
  for (const [k, v] of absorbAssignments(plan, into)) state.assignments.set(k, v);
  recompute();
  app.persist();
  app.render();
  toast(`Moved ${plural(from.stops.length, 'household')} to ${code(into.name)}.`, {
    action: { label: 'Undo', onClick: () => ((state.assignments = before), recompute(), app.persist(), app.render()) },
  });
}

/** Opt-in: sending household street addresses out needs an explicit yes, every time. */
function confirmFind(app, missing) {
  const n = new Set(missing.map((s) => s.key)).size;
  const m = openModal({ title: 'Find addresses on the map' });
  let stopped = false;
  mount(
    m.body,
    html`
      <p style="margin-bottom:12px">To make routes, every household needs a spot on the map. This looks up <strong>${plural(n, 'street address', 'street addresses')}</strong> with OpenStreetMap's free map search.</p>
      <ul style="margin:0 0 12px;padding-left:20px">
        <li>Only the <strong>street and town</strong> are sent. Never names, phone numbers, unit numbers, diet or other details.</li>
        <li>It takes about <strong>${Math.ceil((n * 1.1) / 60)} ${Math.ceil((n * 1.1) / 60) === 1 ? 'minute' : 'minutes'}</strong> (one address per second, as the service asks).</li>
        <li>Answers are saved on this computer, so each address is only looked up once.</li>
      </ul>
      <p class="tip small muted" style="background:var(--bg-soft);padding:10px 14px;border-radius:var(--r-sm)">Check with TABLE that sending family street addresses to OpenStreetMap is OK before using this with real families. You can always pin households by hand instead.</p>
      <div class="mr-progress" hidden><div class="bar"><span></span></div><p class="small" role="status" aria-live="polite"></p></div>
      <div style="display:flex;justify-content:flex-end;gap:12px;margin-top:20px">
        <button class="link-btn" data-cancel>Cancel</button>
        <button class="btn btn-primary" data-go>Find ${plural(n, 'address', 'addresses')}</button>
      </div>`,
  );
  m.body.querySelector('[data-cancel]').onclick = () => {
    stopped = true;
    m.close();
  };
  m.body.querySelector('[data-go]').onclick = async (e) => {
    e.target.disabled = true;
    m.body.querySelector('[data-cancel]').textContent = 'Stop';
    const prog = m.body.querySelector('.mr-progress');
    prog.hidden = false;
    try {
      const { points, notFound } = await findMany(missing, {
        shouldContinue: () => !stopped,
        onProgress: (done, total, found) => {
          prog.querySelector('span').style.width = `${(100 * done) / total}%`;
          prog.querySelector('p').textContent = `Looked up ${done} of ${total}. Found ${found}.`;
        },
      });
      for (const [k, p] of points) state.lookups.set(k, p);
      recompute();
      app.render();
      m.close();
      toast(`Found ${plural(points.size, 'address', 'addresses')}.${notFound.length ? ` ${notFound.length} couldn't be found: pin ${notFound.length === 1 ? 'it' : 'them'} by hand.` : ''}`);
    } catch (err) {
      prog.querySelector('p').textContent = err.message;
      e.target.disabled = false;
    }
  };
}
