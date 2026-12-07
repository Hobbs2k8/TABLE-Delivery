// Driver picker: a small popover under the Driver cell. Type to filter, arrows
// to move, Enter to pick, Esc to close. The last option creates a new driver
// from what was typed.

import { html, mount, el } from './dom.js';

let open = null;

export function closePicker() {
  open?.close();
}

/**
 * anchor: the button the popover hangs from.
 * options: [{ id, label, hint }]; the current one is marked.
 * onPick(id | null)  null = no driver;  onCreate(name)
 */
export function openPicker(anchor, { options, current, onPick, onCreate }) {
  closePicker();
  const pop = el(html`<div class="popover" role="dialog" aria-label="Choose driver">
      <input type="text" placeholder="Type a name" aria-label="Driver name" autocomplete="off" spellcheck="false" />
      <ul role="listbox"></ul>
    </div>`);
  document.body.append(pop);
  const r = anchor.getBoundingClientRect();
  const width = Math.max(240, r.width);
  pop.style.minWidth = `${width}px`;
  pop.style.left = `${Math.min(r.left, window.innerWidth - width - 8)}px`;
  const below = r.bottom + 4;
  pop.style.top = `${below + 320 > window.innerHeight ? Math.max(8, r.top - 324) : below}px`;
  anchor.setAttribute('aria-expanded', 'true');

  const input = pop.querySelector('input');
  const listEl = pop.querySelector('ul');
  let items = [];
  let active = 0;

  const draw = () => {
    const q = input.value.trim().toLowerCase();
    items = options.filter((o) => !q || o.label.toLowerCase().includes(q)).map((o) => ({ ...o, kind: 'driver' }));
    if (!q) items.push({ kind: 'none', id: null, label: 'No driver', hint: '' });
    if (q && !options.some((o) => o.label.toLowerCase() === q)) items.push({ kind: 'create', label: `Create “${input.value.trim()}”`, hint: 'new driver' });
    active = Math.min(active, Math.max(0, items.length - 1));
    mount(
      listEl,
      html`${items.map(
        (o, i) => html`<li role="option" data-i="${i}" aria-selected="${i === active}"><span>${o.label}${o.id && o.id === current ? ' ✓' : ''}</span><span class="hint">${o.hint || ''}</span></li>`,
      )}`,
    );
    listEl.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  };

  const choose = (i) => {
    const o = items[i];
    if (!o) return;
    close();
    if (o.kind === 'create') onCreate(input.value.trim());
    else onPick(o.id);
  };

  const close = () => {
    pop.remove();
    anchor.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', outside, true);
    open = null;
  };
  const outside = (e) => !pop.contains(e.target) && !anchor.contains(e.target) && close();
  open = { close };

  input.addEventListener('input', () => {
    active = 0;
    draw();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      active = Math.min(items.length - 1, active + 1);
      draw();
      e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      active = Math.max(0, active - 1);
      draw();
      e.preventDefault();
    } else if (e.key === 'Enter') {
      choose(active);
      e.preventDefault();
    } else if (e.key === 'Escape') {
      close();
      anchor.focus();
      e.stopPropagation();
      e.preventDefault();
    } else if (e.key === 'Tab') {
      close();
    }
  });
  listEl.addEventListener('mousedown', (e) => {
    const li = e.target.closest('[data-i]');
    if (li) {
      e.preventDefault();
      choose(Number(li.dataset.i));
    }
  });
  setTimeout(() => document.addEventListener('mousedown', outside, true));
  const cur = options.findIndex((o) => o.id === current);
  active = cur >= 0 ? cur : 0;
  draw();
  input.focus();
}

