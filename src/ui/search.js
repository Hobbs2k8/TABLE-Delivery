// Global search (press / or ⌘K): routes, addresses, family last names, drivers.
// Arrows move, Enter opens, Esc closes. Runs on this week's data in the browser.

import { state } from '../state.js';
import { routeParts } from '../lib/routes.js';
import { dayShort } from '../lib/drivers.js';
import { html, mount, el } from './dom.js';

const norm = (s) => String(s ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');

function results(q) {
  const t = norm(q).trim();
  if (!t) return state.routes.slice(0, 8).map((r) => routeResult(r));
  const out = [];
  for (const r of state.routes) {
    const { code, area } = routeParts(r.name);
    if (norm(code).startsWith(t) || norm(`route ${code}`).startsWith(t) || norm(area).includes(t)) out.push(routeResult(r));
  }
  for (const d of state.drivers) {
    if (norm(d.name).includes(t) || (d.phone && d.phone.replace(/\D/g, '').includes(t.replace(/\D/g, '') || '\u0000'))) {
      const on = state.routes.filter((r) => r.driverId === d.id).map((r) => routeParts(r.name).code);
      out.push({ kind: 'Driver', label: d.name, where: on.length ? on.join(', ') : 'no route this week', go: (app) => app.show('drivers') });
    }
  }
  for (const r of state.routes) {
    for (const s of r.stops) {
      const addr = `${s.street}${s.unit ? `, ${s.unit}` : ''}`;
      const where = `${routeParts(r.name).code}${r.day ? ` ${dayShort(r.day)}` : ''} · stop ${s.number}`;
      if (s.lastName && norm(s.lastName).includes(t)) out.push({ kind: 'Family', label: s.lastName, where: `${addr} · ${where}`, go: (app) => app.openRoute(r.id, { stopId: s.id }) });
      else if (norm(addr).includes(t)) out.push({ kind: 'Address', label: addr, where, go: (app) => app.openRoute(r.id, { stopId: s.id }) });
    }
  }
  return out.slice(0, 50);
}

function routeResult(r) {
  const { code, area } = routeParts(r.name);
  return { kind: 'Route', label: `${code}${area ? ` ${area}` : ''}`, where: [r.day && dayShort(r.day), r.driver].filter(Boolean).join(' · '), go: (app) => app.openRoute(r.id) };
}

export function openSearch(app) {
  if (document.querySelector('.palette')) return;
  const back = el('<div class="palette-backdrop"></div>');
  const box = el(html`<div class="palette" role="dialog" aria-label="Search">
      <input type="search" placeholder="Route, address, family name or driver" aria-label="Search" autocomplete="off" spellcheck="false" />
      <ul role="listbox"></ul>
    </div>`);
  document.body.append(back, box);
  const input = box.querySelector('input');
  const listEl = box.querySelector('ul');
  const prev = document.activeElement;
  let items = [];
  let active = 0;

  const draw = () => {
    items = results(input.value);
    active = Math.min(active, Math.max(0, items.length - 1));
    if (!items.length) {
      mount(listEl, html`<li class="none" aria-disabled="true">${state.routes.length ? 'No matches.' : 'Load a file to search it.'}</li>`);
      return;
    }
    mount(
      listEl,
      html`${items.map((it, i) => html`<li role="option" data-i="${i}" aria-selected="${i === active}"><span class="kind">${it.kind}</span><span>${it.label}</span><span class="where">${it.where}</span></li>`)}`,
    );
    listEl.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };
  const close = (restore = true) => {
    back.remove();
    box.remove();
    if (restore) prev?.focus?.();
  };
  const go = (i) => {
    const it = items[i];
    if (!it) return;
    close(false);
    it.go(app);
  };

  input.addEventListener('input', () => {
    active = 0;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') active = Math.min(items.length - 1, active + 1);
    else if (e.key === 'ArrowUp') active = Math.max(0, active - 1);
    else if (e.key === 'Enter') return go(active);
    else if (e.key === 'Escape') {
      e.stopPropagation();
      return close();
    } else return;
    e.preventDefault();
    draw();
  });
  listEl.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) {
      e.preventDefault();
      go(Number(li.dataset.i));
    }
  });
  back.addEventListener('mousedown', () => close());
  draw();
  input.focus();
}
