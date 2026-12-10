// Drivers: name, phone, usual routes, usual days, notes. Edit in place
// (saved as you type); add with the last row; delete with Undo.

import { state, recompute, saveDrivers, setWeekAssign } from '../state.js';
import { newDriver, parseRouteCodes, canonicalCode, DAYS, dayShort } from '../lib/drivers.js';
import { routeParts } from '../lib/routes.js';
import { newId } from '../store/db.js';
import { html, raw, mount, icons, toast } from './dom.js';

/** "01a Tue", or "Tue 03" for made routes whose code already says the day. */
function routeLabel(r) {
  const code = routeParts(r.name).code;
  return `${code}${r.day && !code.startsWith(dayShort(r.day)) ? ` ${dayShort(r.day)}` : ''}`;
}

function thisWeek(d) {
  return state.routes
    .filter((r) => r.driverId === d.id)
    .map(routeLabel)
    .join(', ');
}

/** "Last drove 01a Tue, week of Nov 30" from the route memory (this file's own routes left out). */
function lastDrove(d) {
  const p = state.profiles.get(d.id);
  if (!p) return '';
  const routes = p.routes.map(routeLabel);
  const week = new Date(`${p.week}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return `Last drove ${[...new Set(routes)].join(', ')}, week of ${week}`;
}

function row(d) {
  return html`<tr data-id="${d.id}">
    <td><input class="cell-input" data-field="name" value="${d.name}" aria-label="Name" /></td>
    <td><input class="cell-input" data-field="phone" value="${d.phone}" aria-label="Phone" inputmode="tel" /></td>
    <td><input class="cell-input" data-field="usualRoutes" value="${d.usualRoutes.map(canonicalCode).join(', ')}" aria-label="Usual routes" /></td>
    <td><span class="day-toggles" role="group" aria-label="Usual days">${DAYS.map((day) => html`<button data-day="${day}" aria-pressed="${d.usualDays.includes(day)}">${dayShort(day)}</button>`)}</span></td>
    <td><input class="cell-input" data-field="notes" value="${d.notes}" aria-label="Notes" /></td>
    <td class="muted">${thisWeek(d)}${lastDrove(d) ? html`<div class="small">${lastDrove(d)}</div>` : ''}</td>
    <td class="col-num"><button class="icon-btn" data-delete aria-label="Delete ${d.name}">${raw(icons.close)}</button></td>
  </tr>`;
}

export function renderDrivers(main, app) {
  const drivers = [...state.drivers];
  mount(
    main,
    html`<div class="view">
      <div class="view-head"><h1>Drivers</h1><span class="status-line">${drivers.length}</span></div>
      <div class="table-wrap">
        <table class="grid drivers" aria-label="Drivers">
          <thead><tr><th style="width:18%">Name</th><th style="width:13%">Phone</th><th style="width:14%">Usual routes</th><th>Usual days</th><th>Notes</th><th>This week</th><th class="col-num"></th></tr></thead>
          <tbody>
            ${drivers.map(row)}
            <tr class="add-row"><td colspan="7"><input class="cell-input" data-add placeholder="Add driver: type a name, press Enter" aria-label="Add driver" /></td></tr>
          </tbody>
        </table>
      </div>
    </div>`,
  );

  const find = (el) => state.drivers.find((d) => d.id === el.closest('tr')?.dataset.id);
  const commit = () => {
    saveDrivers();
    recompute();
  };

  main.querySelectorAll('[data-field]').forEach((input) => {
    input.addEventListener('input', () => {
      const d = find(input);
      if (!d) return;
      if (input.dataset.field === 'usualRoutes') return; // parsed on change, so typing "01" isn't cut short
      d[input.dataset.field] = input.value;
      saveDrivers();
    });
    input.addEventListener('change', () => {
      const d = find(input);
      if (!d) return;
      if (input.dataset.field === 'usualRoutes') {
        d.usualRoutes = parseRouteCodes(input.value);
        input.value = d.usualRoutes.join(', ');
      }
      commit();
    });
  });

  main.querySelectorAll('[data-day]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = find(b);
      const day = b.dataset.day;
      d.usualDays = d.usualDays.includes(day) ? d.usualDays.filter((x) => x !== day) : [...d.usualDays, day].sort((a, c) => DAYS.indexOf(a) - DAYS.indexOf(c));
      b.setAttribute('aria-pressed', String(d.usualDays.includes(day)));
      commit();
    }),
  );

  main.querySelectorAll('[data-delete]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = find(b);
      const index = state.drivers.indexOf(d);
      const beforeAssign = { ...state.weekAssign.byRoute };
      state.drivers = state.drivers.filter((x) => x !== d);
      // Their routes this week go back to "no driver".
      setWeekAssign(Object.fromEntries(Object.entries(beforeAssign).map(([k, v]) => [k, v === d.id ? null : v])));
      commit();
      app.render();
      toast(`Deleted ${d.name || 'driver'}.`, {
        action: {
          label: 'Undo',
          onClick: () => {
            state.drivers.splice(index, 0, d);
            setWeekAssign(beforeAssign);
            commit();
            app.render();
          },
        },
      });
    }),
  );

  const add = main.querySelector('[data-add]');
  add.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !add.value.trim()) return;
    state.drivers = [...state.drivers, newDriver(add.value, newId('d_'))];
    commit();
    app.render();
    main.querySelector('[data-add]').focus();
  });
}
