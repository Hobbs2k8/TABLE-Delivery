// The Live view's one request: ask TABLE's own Apps Script (apps-script/Code.gs,
// action "progress") for this week's driver taps.
//
// Sends only the check-in key, the week (a Monday, "2026-12-07") and the day
// ("Tuesday"). Nothing about families, drivers or routes goes out. The answer
// holds what drivers' phones already sent to TABLE's sheet (route, stop #,
// street, unit, time, problem, note, photo file id, whether the family was told);
// the script never returns anything from the Contacts tab.

const TIMEOUT_MS = 20000;

/** An error the Live view can show as is. `code`: 'offline' | 'unreachable' | 'timeout' | 'no-answer' | 'bad-key' | 'old-script' | 'error'. */
export class ProgressError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export const OLD_SCRIPT_HELP =
  'TABLE’s sheet is running an older script that can’t show live progress. Paste the new Code.gs into the Apps Script editor, run setup, then Deploy > Manage deployments > Edit > Version: New version > Deploy.';

/**
 * This week's taps from TABLE's sheet: resolves { taps, truncated, scanned } or throws a ProgressError.
 * checkin: { url, key } from Settings. week: 'YYYY-MM-DD'. day: 'Tuesday', or '' for every day.
 */
export async function fetchProgress(checkin, { week, day = '' }, { timeoutMs = TIMEOUT_MS, fetchImpl = globalThis.fetch } = {}) {
  if (!checkin?.url || !checkin?.key) throw new ProgressError('not-connected', 'Check-in is not connected.');
  const body = { action: 'progress', key: checkin.key, week };
  if (day && day !== 'all') body.day = day;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let res;
  try {
    // A text/plain body keeps this a "simple" request, which Apps Script accepts from any site.
    res = await fetchImpl(checkin.url, { method: 'POST', body: JSON.stringify(body), signal: controller?.signal });
  } catch (e) {
    if (e?.name === 'AbortError') throw new ProgressError('timeout', 'TABLE’s sheet took too long to answer. Trying again soon.');
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ProgressError('offline', 'This computer is offline. Trying again when it reconnects.');
    throw new ProgressError('unreachable', 'Could not reach TABLE’s sheet. Trying again soon.');
  } finally {
    if (timer) clearTimeout(timer);
  }
  const data = await res.json().catch(() => null);
  if (!data) throw new ProgressError('no-answer', 'No answer from TABLE’s sheet. Check the web app URL in Settings, and that the deployment is set to Anyone.');
  if (!data.ok) {
    if (data.error === 'bad key') throw new ProgressError('bad-key', 'TABLE’s sheet did not accept the key. Check it in Settings.');
    if (data.error === 'unknown action') throw new ProgressError('old-script', OLD_SCRIPT_HELP);
    throw new ProgressError('error', `TABLE’s sheet said: ${data.error || 'error'}.`);
  }
  return { taps: Array.isArray(data.taps) ? data.taps : [], truncated: Boolean(data.truncated), scanned: Number(data.scanned) || 0 };
}
