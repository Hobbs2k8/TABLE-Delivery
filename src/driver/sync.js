// Sends what is waiting in the phone's outbox to TABLE's own Google Sheet
// (apps-script/Code.gs), oldest first. Each route link carries its sheet's
// address and key; they travel with every queued tap, so routes from different
// sheets can't get mixed up. A tap that fails stays queued and is tried again.

import * as outbox from './outbox.js';

let sending = false;

/**
 * Try to send everything waiting. Returns '' when all went (or nothing was waiting),
 * otherwise why not: 'bad-key' (TABLE's sheet refused the route), 'offline' or 'unreachable'.
 * Returns null when a send was already running.
 * `targetFor(event)` finds a sheet for taps queued by the older check-in page, which didn't record one.
 */
export async function flush(targetFor = () => null) {
  if (sending) return null;
  sending = true;
  let error = '';
  try {
    const waiting = (await outbox.pending()).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const stuck = new Set(); // a sheet that failed this round: its later taps wait so they arrive in order
    for (const rec of waiting) {
      const { _u, _k, ...event } = rec;
      const target = _u ? { u: _u, k: _k } : targetFor(event);
      if (!target?.u || stuck.has(target.u)) continue;
      let body = null;
      try {
        const res = await fetch(target.u, {
          method: 'POST',
          body: JSON.stringify({ action: 'checkin', key: target.k, event }),
          signal: typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(60000) : undefined,
        });
        body = await res.json().catch(() => null);
      } catch {
        body = null;
      }
      if (!body?.ok) {
        stuck.add(target.u);
        error = body?.error === 'bad key' ? 'bad-key' : navigator.onLine === false ? 'offline' : 'unreachable';
        continue;
      }
      await outbox.sent(event.id, { notified: body.notified || '' }).catch(() => {});
    }
  } finally {
    sending = false;
  }
  return error;
}

export function describeSyncError(code, waiting) {
  if (!waiting) return '';
  if (code === 'bad-key') return 'TABLE’s check-in sheet did not accept this route. Tell the coordinator.';
  if (code === 'offline' || (typeof navigator !== 'undefined' && navigator.onLine === false)) return `${waiting} waiting to send (no signal). They send by themselves when you have signal. Keep this app open.`;
  if (code === 'unreachable') return `${waiting} waiting to send. Could not reach TABLE’s sheet; will keep trying.`;
  return `${waiting} waiting to send.`;
}
