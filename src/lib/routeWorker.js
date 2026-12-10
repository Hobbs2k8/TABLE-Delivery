// Runs the route search off the page's main thread, so the page stays
// responsive while a big week is being routed (a few seconds for ~500 households).
// { households, opts } makes routes; { task: 'keep', input } keeps last week's (lib/stableRoutes.js).
import { build } from './routing.js';
import { keepRoutes } from './stableRoutes.js';

self.onmessage = (e) => {
  try {
    const result = e.data.task === 'keep' ? keepRoutes(e.data.input) : build(e.data.households, e.data.opts);
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({ ok: false, error: err.message });
  }
};
