// Route memory on screen: load it at startup, and after any change to this
// week's routes or drivers (every save goes through store/local.js) remember
// the week's routes by door, so next week can keep them.
// What is stored, and why no names: see lib/stableRoutes.js.

import { state, hasWeek, memoryKey } from '../state.js';
import { getSetting, setSetting } from '../store/db.js';
import * as local from '../store/local.js';
import { MEMORY_SETTING, normalizeMemory, snapshot, remember, sameRoutes, deliveryWeek } from '../lib/stableRoutes.js';

let timer = null;

/** Read the memory from this browser (again after a backup import). */
export async function loadRouteMemory() {
  state.routeMemory = normalizeMemory(await getSetting(MEMORY_SETTING, null).catch(() => null));
}

/** At startup: read the memory, then remember the week after each save. */
export async function startRouteMemory() {
  await loadRouteMemory();
  local.onSaved(rememberSoon);
}

export function rememberSoon() {
  clearTimeout(timer);
  timer = setTimeout(rememberNow, 600);
}

/** Save this week's routes (only when there are some) unless nothing changed. */
export async function rememberNow() {
  clearTimeout(timer);
  if (!hasWeek() || !state.routes.length) return;
  const entry = snapshot(state.routes, { week: deliveryWeek(state.uploadedAt), file: state.fileName });
  const old = state.routeMemory.entries.find((e) => e.key === memoryKey());
  if (old && sameRoutes(old, entry)) return;
  state.routeMemory = remember(state.routeMemory, entry);
  await setSetting(MEMORY_SETTING, state.routeMemory).catch(() => {});
}
