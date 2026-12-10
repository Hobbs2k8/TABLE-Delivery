// Warnings: a count in the top bar that opens a list (no modal). File
// warnings from parsing, and map items that need a fix, each with its action.

import { state } from '../state.js';
import { plural } from '../lib/text.js';
import { html, mount, el } from './dom.js';
import { openComplexSetup } from './complexSetup.js';
import { openNewAddresses } from './addressList.js';

const mapItems = () => state.issues.filter((i) => i.kind !== 'skipped-rows'); // skipped rows are already file warnings

/** The top-bar count: problems found reading the file. Map items are listed in the popover too. */
export const warningCount = () => state.warnings.length;
export const hasMapItems = () => mapItems().length > 0;

export function openWarnings(anchor, app) {
  const existing = document.querySelector('.popover.warnings');
  if (existing) return existing.remove();
  const pop = el(html`<div class="popover warnings" role="dialog" aria-label="Warnings" style="max-width:480px;width:min(480px,calc(100% - 16px))"><div class="pop-body"></div></div>`);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  pop.style.top = `${r.bottom + 4}px`;
  pop.style.left = `${Math.max(8, Math.min(r.right - 480, window.innerWidth - 488))}px`;

  const items = mapItems();
  const byKind = state.warnings.reduce((m, w) => ((m[w.kind] ||= []).push(w), m), {});
  const names = { 'missing-stop': 'Missing stop numbers', 'not-on-sheet': 'In MASTER, not on a route sheet', 'not-in-master': 'On a route sheet, not in MASTER', skipped: 'Rows left out', totals: "Totals don't match the sheet", unreadable: "Tabs that couldn't be read", 'no-bags': 'No bag counts', 'no-day': 'No delivery day', 'master-only': 'Read from MASTER only' };
  const complexes = items.find((i) => i.kind === 'setup-complex');
  const others = items.filter((i) => i.kind !== 'setup-complex');
  mount(
    pop.querySelector('.pop-body'),
    html`
      ${Object.entries(byKind).map(
        ([kind, list]) => html`<h3>${names[kind] || 'File'} · ${list.length}</h3><ul>${list.map((w) => html`<li><span>${w.text}</span>${w.route && state.routes.find((r) => r.name.toLowerCase().startsWith(w.route)) ? html`<button class="link-btn" data-route-code="${w.route}">Open</button>` : ''}</li>`)}</ul>`,
      )}
      ${others.length
        ? html`<h3>Map</h3><ul>${others.map((i) => {
            const action = {
              'new-addresses': html`<button class="link-btn" data-new>Review</button>`,
              'unmatched-units': html`<button class="link-btn" data-complex="${i.complexId}">Fix</button>`,
              conflicts: html`<button class="link-btn" data-complex="${i.complexId}">Fix</button>`,
              'over-limit': html`<button class="link-btn" data-route="${i.routeId}">Open</button>`,
            }[i.kind];
            return html`<li><span>${i.title}</span>${action || ''}</li>`;
          })}</ul>`
        : ''}
      ${complexes
        ? html`<details class="more"><summary>${complexes.title}: ${plural(complexes.households, 'household')} go to a main entrance</summary>
            <ul>${complexes.items.map((c) => html`<li><span>${c.street} <span class="muted">· ${plural(c.households, 'household')}</span></span><button class="link-btn" data-setup="${c.key}">Set up</button></li>`)}</ul>
          </details>`
        : ''}
      ${!items.length && !state.warnings.length ? html`<p class="muted">No warnings.</p>` : ''}`,
  );

  const close = () => {
    pop.remove();
    document.removeEventListener('mousedown', outside, true);
    document.removeEventListener('keydown', onKey, true);
  };
  const outside = (e) => !pop.contains(e.target) && !anchor.contains(e.target) && close();
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
      anchor.focus();
    }
  };
  setTimeout(() => document.addEventListener('mousedown', outside, true));
  document.addEventListener('keydown', onKey, true);

  pop.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    close();
    if (b.dataset.setup) {
      const c = state.issues.find((i) => i.kind === 'setup-complex')?.items.find((x) => x.key === b.dataset.setup);
      if (c) openComplexSetup(app, { candidate: c });
    } else if ('new' in b.dataset) openNewAddresses(app);
    else if (b.dataset.complex) openComplexSetup(app, { complexId: b.dataset.complex });
    else if (b.dataset.route) app.openRoute(b.dataset.route);
    else if (b.dataset.routeCode) app.openRoute(state.routes.find((r) => r.name.toLowerCase().startsWith(b.dataset.routeCode)).id);
  });
  pop.querySelector('button')?.focus();
}
