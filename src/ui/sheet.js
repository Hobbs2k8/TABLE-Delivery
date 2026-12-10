// The printed driver sheet: header, QR codes, numbered stop table.
// Paper only; the on-screen route view is ui/routePanel.js.

import { packetText } from '../lib/newFamilies.js';
import QRCode from 'qrcode';
import { html, raw } from './dom.js';
import { deliveryDate } from '../lib/drivers.js';
import { routeParts } from '../lib/routes.js';
import { driverLink, weekOf } from '../lib/checkin.js';
import { state } from '../state.js';

const qrCache = new Map();

/** SVG QR code for a link. Low error correction keeps codes less dense, which scans better from paper. */
export async function qrSvg(url) {
  if (!qrCache.has(url)) {
    qrCache.set(url, await QRCode.toString(url, { type: 'svg', errorCorrectionLevel: 'L', margin: 2, color: { dark: '#000000', light: '#ffffff' } }));
  }
  return qrCache.get(url);
}

/**
 * The driver app link for a route: the route itself is in the link, so scanning it saves the route on the
 * driver's phone. Works with or without TABLE's check-in sheet; without it the driver gets the map and
 * list but no photos or messages to families. '' only when there is no address to build it from.
 * The week is the Monday of the week the route delivers in (a sheet printed on a weekend is for next week).
 */
export function checkinLink(route) {
  if (typeof location === 'undefined') return '';
  const c = state.checkin || {};
  const delivers = deliveryDate(route.day, state.uploadedAt);
  return driverLink(location.href, route, { url: c.url || '', key: c.url ? c.key || '' : '', week: weekOf(delivers || new Date()), lookups: state.lookups });
}

export async function prepareQrs(routes) {
  await Promise.all(
    routes.flatMap((r) => {
      const ci = checkinLink(r);
      return [...r.links.map((l) => qrSvg(l.url)), ...(ci ? [qrSvg(ci)] : [])];
    }),
  );
}

/** "C" or "400" alone is unclear on paper; show "Bldg C". Longer labels print as typed. */
export const buildingText = (label) => (/^[A-Z0-9-]{1,4}$/i.test(label.trim()) ? `Bldg ${label.trim()}` : label);

function aptCell(s) {
  const parts = [];
  if (s.unit) parts.push(html`<span class="apt">Apt ${s.unit}</span>`);
  if (s.place.kind === 'building' && s.place.label) parts.push(html`<div><span class="bldg">${buildingText(s.place.label)}</span></div>`);
  return parts;
}

/** "Tuesday, Nov 10" for the route's day in the week the file was loaded. */
export function sheetDate(route) {
  const d = deliveryDate(route.day, state.uploadedAt);
  return d ? d.toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' }) : route.day || '';
}

/**
 * One printed driver sheet (print.css styles it; nothing here is interactive).
 * Driver name and date in the header; stop numbers, bags and diet notes prominent.
 * Household names and phone numbers are not printed (TABLE's paper sheets don't have them).
 */
export function renderSheet(route) {
  const { code, area } = routeParts(route.name);
  let prevBuilding = null;
  let prevNote = '';
  const rows = route.stops.map((s) => {
    const b = s.place.buildingId || null;
    const groupStart = b && b !== prevBuilding && s.number > 1;
    prevBuilding = b;
    const regular = (s.bags ?? 0) - (s.special ?? 0);
    // One note shared by a run of households (TABLE merges that cell) prints once.
    const same = s.notes && s.notes === prevNote;
    prevNote = s.notes || '';
    const notes = [s.place.note, same ? '″ same as above' : s.notes].filter(Boolean);
    return html`
      <tr class="${[groupStart && 'group-start', s.newFamily && 'new-family'].filter(Boolean).join(' ')}">
        <td class="stop-num">${s.number}</td>
        <td class="addr-cell">
          <div class="addr">${s.street}</div>
          <div class="town">${s.city}</div>
          ${s.newFamily ? html`<div class="newfam">New family · ${packetText(s.language)}</div>` : ''}
        </td>
        <td>${aptCell(s)}</td>
        <td class="bags">${regular}</td>
        <td class="bags">${s.special || ''}</td>
        <td class="diet">${(s.dietNotes || []).join('\n')}</td>
        <td class="lang">${s.language}</td>
        <td class="notes">${notes.join('\n')}</td>
        <td class="col-check"><span class="check" aria-hidden="true"></span></td>
      </tr>`;
  });

  const qrs = route.links.map(
    (l) => html`<div class="qr-card">${raw(qrCache.get(l.url) || '')}<span>${route.links.length > 1 ? l.label : 'Google Maps'}</span></div>`,
  );
  const ci = checkinLink(route);
  if (ci) qrs.push(html`<div class="qr-card checkin">${raw(qrCache.get(ci) || '')}<span>Driver app</span></div>`);

  return html`
    <article class="sheet">
      <header class="sheet-head">
        <img class="sheet-logo" src="${import.meta.env.BASE_URL}table-logo.png" alt="TABLE" />
        <div class="sheet-name">
          <div class="sheet-title">Route ${code}</div>
          ${area ? html`<div class="sheet-area">${area}</div>` : ''}
        </div>
        <dl class="sheet-facts">
          <div><dt>Driver</dt><dd>${route.driver || '______________________'}</dd></div>
          <div><dt>Date</dt><dd>${sheetDate(route)}</dd></div>
          <div><dt>Stops</dt><dd>${route.households}</dd></div>
          <div><dt>Bags</dt><dd>${route.bags}${route.special ? ` (${route.bags - route.special} regular, ${route.special} special)` : ''}</dd></div>
        </dl>
      </header>
      <div class="qr-row">
        ${qrs}
        <p class="qr-help">Scan with your phone camera to open Google Maps with the stops in order.${route.links.length > 1 ? ' When one part is done, scan the next.' : ''}${ci ? ' Scan Driver app to open this route on your phone: map, next stop and delivery photos.' : ''}</p>
      </div>
      <table class="stops">
        <thead><tr><th>#</th><th>Address</th><th>Apt / Bldg</th><th class="bags">Reg</th><th class="bags">Spec</th><th>Special diet</th><th>Language</th><th>Delivery notes</th><th class="col-check">✓</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </article>`;
}
