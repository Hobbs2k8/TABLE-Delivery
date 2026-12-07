// Match columns: only for a file layout the app hasn't seen. TABLE's workbook
// and remembered layouts skip it. The answer is remembered for next time.

import { state } from '../state.js';
import { FIELDS, missingRequired } from '../lib/columns.js';
import { html, raw, mount } from './dom.js';
import { loadStops, rememberMapping } from './fileLoad.js';

function example(header) {
  if (!header) return '';
  const v = state.rows.map((r) => r[header]).find((x) => String(x ?? '').trim());
  return v ? String(v).slice(0, 60) : 'empty';
}

export function renderColumns(main, app) {
  if (!state.rows.length) return app.show('week');
  const missing = missingRequired(state.mapping);
  const fields = FIELDS.filter((f) => f.key !== 'lastName' || state.headers.length);
  mount(
    main,
    html`<div class="view">
      <div class="view-head">
        <h1>Match columns</h1>
        <span class="status-line">${state.pending?.fileName || ''} · ${state.rows.length} rows</span>
        <span class="grow"></span>
        <button class="btn" data-cancel>Cancel</button>
        <button class="btn btn-primary" data-apply ${missing.length ? raw('disabled') : ''}>Use these columns</button>
      </div>
      ${missing.length ? html`<p class="warn-text" style="margin-bottom:10px">Choose the street address column.</p>` : ''}
      <div class="map-cols">
        ${fields.map((f) => {
          const current = state.mapping[f.key];
          return html`<label class="label" for="map-${f.key}">${f.label}${f.required ? ' *' : ''}</label>
            <select class="input" id="map-${f.key}" data-field="${f.key}">
              <option value="">${f.required ? 'Choose…' : 'Not in this file'}</option>
              ${state.headers.map((h) => html`<option value="${h}" ${h === current ? raw('selected') : ''}>${h}</option>`)}
            </select>
            <span class="example">${example(current)}</span>`;
        })}
      </div>
    </div>`,
  );

  main.querySelectorAll('select[data-field]').forEach((sel) =>
    sel.addEventListener('change', () => {
      const key = sel.dataset.field;
      state.mapping = { ...state.mapping, [key]: sel.value || null };
      for (const [k, v] of Object.entries(state.mapping)) if (k !== key && v && v === sel.value) state.mapping[k] = null; // one field per column
      app.render();
      main.querySelector(`#map-${key}`)?.focus();
    }),
  );
  main.querySelector('[data-cancel]').addEventListener('click', () => {
    state.rows = [];
    state.pending = null;
    app.show('week');
  });
  main.querySelector('[data-apply]').addEventListener('click', async () => {
    await rememberMapping();
    await loadStops(app);
  });
}
