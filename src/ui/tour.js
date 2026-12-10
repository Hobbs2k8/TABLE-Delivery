// A guided tour: a spotlight that glides (and zooms in) from one part of the
// screen to the next, with a short card explaining it. Some steps ask the
// person to click the highlighted thing themselves, so they learn by doing.
// Used by the demo build (src/demo/), in the coordinator app and the driver app.
//
// A step: {
//   el:     CSS selector or () => Element (optional; no element = a centered card)
//   title, text: what to say (text may use <b>, <em> and <br>; nothing from users goes in here)
//   before: async () => {}   get the screen ready (open a view, a route...)
//   click:  true             wait until the person clicks the highlighted element
//   until:  () => boolean    or wait until this is true (checked a few times a second)
//   zoom:   false | number   zoom in on the element (default: a gentle automatic zoom on look-only steps)
//   pad:    number           space around the element (default 8)
// }

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
// Tour copy is written in this repo; allow a few tags in it and escape the rest.
const rich = (s) => esc(s).replace(/&lt;(\/?)(b|em|br)&gt;/g, '<$1$2>');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Run a tour. Returns { close }.
 * opts: { chapter: 'Name', zoomRoot: Element to scale when zooming, onClose(finished), nextLabel: 'Next chapter' }
 */
export function runTour(steps, opts = {}) {
  const doc = opts.doc || document;
  const win = doc.defaultView;
  const zoomRoot = opts.zoomRoot || null;
  let index = -1;
  let closed = false;
  let target = null;
  let poll = null;
  let token = 0;

  const root = doc.createElement('div');
  root.className = 'tour';
  root.innerHTML = `
    <div class="tour-block" data-b="top"></div><div class="tour-block" data-b="left"></div>
    <div class="tour-block" data-b="right"></div><div class="tour-block" data-b="bottom"></div>
    <div class="tour-block" data-b="center"></div>
    <div class="tour-hole"></div>
    <div class="tour-card" role="dialog" aria-modal="false" aria-labelledby="tour-title">
      <div class="tour-top"><span class="tour-chapter"></span><button class="tour-x" data-tour="close" aria-label="Close the tour">×</button></div>
      <h2 id="tour-title" class="tour-title"></h2>
      <div class="tour-text" aria-live="polite"></div>
      <p class="tour-do" hidden></p>
      <div class="tour-foot">
        <span class="tour-count"></span>
        <span class="tour-btns"><button class="tour-btn" data-tour="back">Back</button><button class="tour-btn primary" data-tour="next">Next</button></span>
      </div>
      <div class="tour-dots" aria-hidden="true"></div>
    </div>`;
  doc.body.append(root);
  const $ = (s) => root.querySelector(s);
  const hole = $('.tour-hole');
  const card = $('.tour-card');
  const blocks = Object.fromEntries([...root.querySelectorAll('.tour-block')].map((b) => [b.dataset.b, b]));
  $('.tour-chapter').textContent = opts.chapter || 'Guided tour';
  $('.tour-dots').innerHTML = steps.map(() => '<i></i>').join('');
  const prevOverflow = doc.documentElement.style.overflow;

  // Starts covering the whole screen, so the first step zooms in on its element.
  setBox(hole, { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight });

  function setBox(node, r) {
    node.style.left = `${r.left}px`;
    node.style.top = `${r.top}px`;
    node.style.width = `${Math.max(0, r.width)}px`;
    node.style.height = `${Math.max(0, r.height)}px`;
  }

  const find = (step) => {
    if (!step.el) return null;
    try {
      const n = typeof step.el === 'function' ? step.el() : doc.querySelector(step.el);
      return n && n.getClientRects().length ? n : null;
    } catch {
      return null;
    }
  };

  async function waitFor(step, mine) {
    if (!step.el) return null; // a card with nothing to point at: show it now
    for (let t = 0; t < 40 && mine === token; t++) {
      const n = find(step);
      if (n) return n;
      await wait(100);
    }
    return null;
  }

  function unzoom() {
    if (!zoomRoot) return;
    zoomRoot.style.transform = '';
    zoomRoot.classList.remove('tour-zoomed');
  }

  function zoomTo(node, step) {
    if (!zoomRoot || !node || step.click || step.until || step.zoom === false || reduced()) return false;
    unzoom();
    const r = node.getBoundingClientRect();
    const base = zoomRoot.getBoundingClientRect();
    const auto = Math.min((win.innerWidth * 0.5) / Math.max(r.width, 1), (win.innerHeight * 0.45) / Math.max(r.height, 1));
    const scale = Math.max(1, Math.min(typeof step.zoom === 'number' ? step.zoom : auto, 1.6));
    if (scale < 1.05) return false;
    // Grow from the target's center, then slide so the grown target stays on screen
    // (below anything fixed above the zoomed area, like the demo bar).
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const m = 12;
    const minTop = Math.max(0, base.top) + m;
    const shift = (lo, hi, min, max) => (hi > max ? max - hi : 0) || (lo < min ? min - lo : 0);
    const dx = shift(cx - (scale * r.width) / 2, cx + (scale * r.width) / 2, m, win.innerWidth - m);
    const dy = shift(cy - (scale * r.height) / 2, cy + (scale * r.height) / 2, minTop, win.innerHeight - m);
    zoomRoot.style.transformOrigin = `${cx - base.left}px ${cy - base.top}px`;
    zoomRoot.classList.add('tour-zoomed');
    zoomRoot.style.transform = `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(${scale.toFixed(3)})`;
    return true;
  }

  function place() {
    if (closed) return;
    const step = steps[index];
    if (step && step.el) {
      const fresh = find(step);
      if (fresh) target = fresh;
    }
    const vw = win.innerWidth;
    const vh = win.innerHeight;
    let r;
    if (target && target.isConnected) {
      const b = target.getBoundingClientRect();
      const pad = step?.pad ?? 8;
      const left = Math.max(4, b.left - pad);
      const top = Math.max(4, b.top - pad);
      r = { left, top, width: Math.min(vw - 4, b.right + pad) - left, height: Math.min(vh - 4, b.bottom + pad) - top };
      root.classList.remove('no-target');
    } else {
      r = { left: vw / 2, top: vh / 2, width: 0, height: 0 };
      root.classList.add('no-target');
    }
    setBox(hole, r);
    setBox(blocks.top, { left: 0, top: 0, width: vw, height: r.top });
    setBox(blocks.bottom, { left: 0, top: r.top + r.height, width: vw, height: vh - r.top - r.height });
    setBox(blocks.left, { left: 0, top: r.top, width: r.left, height: r.height });
    setBox(blocks.right, { left: r.left + r.width, top: r.top, width: vw - r.left - r.width, height: r.height });
    setBox(blocks.center, r);
    blocks.center.hidden = Boolean(step?.click || step?.until);

    // The card goes on the side with the most room, and never covers the highlighted part.
    const cw = Math.min(360, vw - 24);
    card.style.width = `${cw}px`;
    const ch = card.offsetHeight || 220;
    const gap = 16;
    let x;
    let y;
    if (!target) {
      x = (vw - cw) / 2;
      y = (vh - ch) / 2;
    } else {
      const room = { right: vw - (r.left + r.width), left: r.left, bottom: vh - (r.top + r.height), top: r.top };
      if (room.right >= cw + gap * 2) {
        x = r.left + r.width + gap;
        y = r.top + r.height / 2 - ch / 2;
      } else if (room.left >= cw + gap * 2) {
        x = r.left - cw - gap;
        y = r.top + r.height / 2 - ch / 2;
      } else if (room.bottom >= ch + gap * 2) {
        x = r.left + r.width / 2 - cw / 2;
        y = r.top + r.height + gap;
      } else if (room.top >= ch + gap * 2) {
        x = r.left + r.width / 2 - cw / 2;
        y = r.top - ch - gap;
      } else {
        x = vw - cw - 12; // big element: card in a corner over it
        y = vh - ch - 12;
      }
    }
    card.style.left = `${Math.max(12, Math.min(x, vw - cw - 12))}px`;
    card.style.top = `${Math.max(12, Math.min(y, vh - ch - 12))}px`;
  }

  async function go(i) {
    if (closed) return;
    if (i < 0) return;
    if (i >= steps.length) return finish(true);
    const mine = ++token;
    index = i;
    clearInterval(poll);
    const step = steps[i];
    root.classList.add('moving');
    unzoom();
    try {
      await step.before?.();
    } catch {
      // the screen couldn't be prepared: the card still explains
    }
    if (mine !== token || closed) return;
    target = await waitFor(step, mine);
    if (mine !== token || closed) return;
    doc.documentElement.style.overflow = '';
    if (target) {
      const b = target.getBoundingClientRect();
      if (b.top < 0 || b.bottom > win.innerHeight || b.left < 0 || b.right > win.innerWidth) {
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
        await wait(reduced() ? 0 : 380);
      }
    }
    if (mine !== token || closed) return;
    doc.documentElement.style.overflow = 'hidden';
    const zoomed = zoomTo(target, step);

    $('.tour-title').textContent = step.title || '';
    $('.tour-text').innerHTML = rich(step.text || '');
    const doLine = $('.tour-do');
    doLine.hidden = !(step.click || step.until);
    doLine.textContent = step.click ? step.doText || 'Your turn: click the highlighted part.' : step.until ? step.doText || 'Your turn: try it in the highlighted part.' : '';
    $('.tour-count').textContent = `${i + 1} of ${steps.length}`;
    root.querySelectorAll('.tour-dots i').forEach((d, k) => d.classList.toggle('on', k <= i));
    $('[data-tour="back"]').disabled = i === 0;
    const next = $('[data-tour="next"]');
    next.textContent = step.click || step.until ? 'Skip' : i === steps.length - 1 ? opts.nextLabel || 'Finish' : 'Next';
    next.classList.toggle('primary', !(step.click || step.until));

    place();
    if (zoomed) {
      await wait(reduced() ? 0 : 480); // let the zoom settle, then fit the spotlight to the zoomed element
      if (mine !== token || closed) return;
      place();
    }
    root.classList.remove('moving');
    next.focus({ preventScroll: true });

    poll = setInterval(() => {
      if (step.until && mine === token) {
        let done = false;
        try {
          done = step.until();
        } catch {
          done = false;
        }
        if (done) {
          // Move on straight away, before the spotlight loses what the person just used (a closed menu).
          clearInterval(poll);
          setTimeout(() => mine === token && go(index + 1), 250);
          return;
        }
      }
      place();
    }, 300);
  }

  function finish(done) {
    if (closed) return;
    closed = true;
    token++;
    clearInterval(poll);
    unzoom();
    doc.documentElement.style.overflow = prevOverflow;
    doc.removeEventListener('click', onDocClick, true);
    doc.removeEventListener('keydown', onKey, true);
    win.removeEventListener('resize', place);
    root.classList.add('leaving');
    setTimeout(() => root.remove(), reduced() ? 0 : 200);
    opts.onClose?.(done);
  }

  // A click on the highlighted element moves a "click" step on (after the app has handled it).
  function onDocClick(e) {
    const step = steps[index];
    if (!step?.click || !target || closed) return;
    if (target.contains(e.target)) {
      const mine = token;
      setTimeout(() => mine === token && go(index + 1), 450);
    }
  }

  function onKey(e) {
    if (closed) return;
    const step = steps[index];
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      finish(false);
    } else if (e.key === 'ArrowRight' && !(step?.click || step?.until)) {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      go(index - 1);
    }
  }

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    if (b.dataset.tour === 'close') finish(false);
    else if (b.dataset.tour === 'back') go(index - 1);
    else if (b.dataset.tour === 'next') go(index + 1);
  });
  doc.addEventListener('click', onDocClick, true);
  doc.addEventListener('keydown', onKey, true);
  win.addEventListener('resize', place);

  go(opts.startAt || 0);
  return { close: () => finish(false) };
}
