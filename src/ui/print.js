// Printing driver sheets: one route, the selected routes, or a whole day.

import { html, mount, toast } from './dom.js';
import { renderSheet, prepareQrs } from './sheet.js';

export async function printRoutes(routes) {
  if (!routes.length) return;
  toast(routes.length === 1 ? `Preparing ${routes[0].title}` : `Preparing ${routes.length} route sheets`);
  await prepareQrs(routes);
  mount(document.getElementById('print-root'), html`${routes.map((r) => renderSheet(r))}`);
  // Let the browser lay out the QR codes before the print dialog opens.
  requestAnimationFrame(() => setTimeout(() => window.print(), 50));
}
