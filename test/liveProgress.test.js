// The Live view's request (src/services/progress.js) against the real apps-script/Code.gs on fake Google services,
// and the Drive photo links (src/services/drivePhotos.js).
import { describe, it, expect, beforeEach } from 'vitest';
import { fetchProgress, ProgressError } from '../src/services/progress.js';
import { photoViewUrl, photoThumbUrl, isPhotoId } from '../src/services/drivePhotos.js';
import { fakeGoogle } from './helpers/fakeGoogle.js';

const URL_ = 'https://script.google.com/macros/s/TEST/exec';
const ev = (over = {}) => ({ id: 'e1', type: 'delivered', at: '2026-12-08T15:00:00.000Z', week: '2026-12-07', day: 'Tuesday', route: 'Route 01a', stop: 1, street: '1 Elm St', unit: '', building: '', bags: 1, ...over });

describe('fetchProgress', () => {
  let g, key, sent;
  const viaSheet = async (url, { body }) => {
    sent.push({ url, body: JSON.parse(body) });
    return { json: async () => g.post(JSON.parse(body)) };
  };

  beforeEach(() => {
    g = fakeGoogle();
    key = g.ctx.setup();
    sent = [];
  });

  it('asks TABLE’s sheet for the week and day, sending nothing else', async () => {
    g.post({ action: 'checkin', key, event: ev() });
    g.post({ action: 'checkin', key, event: ev({ id: 'e2', day: 'Wednesday' }) });
    const res = await fetchProgress({ url: URL_, key }, { week: '2026-12-07', day: 'Tuesday' }, { fetchImpl: viaSheet });
    expect(res.taps.map((t) => t.id)).toEqual(['e1']);
    expect(res.truncated).toBe(false);
    expect(sent).toEqual([{ url: URL_, body: { action: 'progress', key, week: '2026-12-07', day: 'Tuesday' } }]);
  });

  it('leaves the day out for every day', async () => {
    await fetchProgress({ url: URL_, key }, { week: '2026-12-07', day: 'all' }, { fetchImpl: viaSheet });
    await fetchProgress({ url: URL_, key }, { week: '2026-12-07', day: '' }, { fetchImpl: viaSheet });
    expect(sent.map((s) => s.body)).toEqual([
      { action: 'progress', key, week: '2026-12-07' },
      { action: 'progress', key, week: '2026-12-07' },
    ]);
  });

  const fails = async (promise) => {
    try {
      await promise;
    } catch (e) {
      expect(e).toBeInstanceOf(ProgressError);
      return e;
    }
    throw new Error('expected a ProgressError');
  };

  it('explains a wrong key', async () => {
    const e = await fails(fetchProgress({ url: URL_, key: 'wrong' }, { week: '2026-12-07' }, { fetchImpl: viaSheet }));
    expect(e.code).toBe('bad-key');
    expect(e.message).toMatch(/key/);
  });

  it('tells staff to paste the new script when the sheet runs an older one', async () => {
    const old = async () => ({ json: async () => ({ ok: false, error: 'unknown action' }) });
    const e = await fails(fetchProgress({ url: URL_, key }, { week: '2026-12-07' }, { fetchImpl: old }));
    expect(e.code).toBe('old-script');
    expect(e.message).toMatch(/Code\.gs/);
    expect(e.message).toMatch(/New version/);
  });

  it('explains no answer (a sign-in page instead of JSON)', async () => {
    const html = async () => ({ json: async () => JSON.parse('<html>') });
    expect((await fails(fetchProgress({ url: URL_, key }, { week: '2026-12-07' }, { fetchImpl: html }))).code).toBe('no-answer');
  });

  it('explains an unreachable sheet', async () => {
    const down = async () => {
      throw new TypeError('Failed to fetch');
    };
    const e = await fails(fetchProgress({ url: URL_, key }, { week: '2026-12-07' }, { fetchImpl: down }));
    expect(['unreachable', 'offline']).toContain(e.code);
  });

  it('gives up after the timeout', async () => {
    const slow = (url, { signal }) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))));
    const e = await fails(fetchProgress({ url: URL_, key }, { week: '2026-12-07' }, { fetchImpl: slow, timeoutMs: 10 }));
    expect(e.code).toBe('timeout');
  });

  it('passes on other errors from the sheet', async () => {
    const e = await fails(fetchProgress({ url: URL_, key }, { week: 'soon' }, { fetchImpl: viaSheet }));
    expect(e.code).toBe('error');
    expect(e.message).toMatch(/bad week/);
  });

  it('does nothing without a URL and key', async () => {
    expect((await fails(fetchProgress({ url: '', key: '' }, { week: '2026-12-07' }, { fetchImpl: viaSheet }))).code).toBe('not-connected');
    expect(sent).toEqual([]);
  });
});

describe('Drive photo links', () => {
  it('builds the viewer and thumbnail links from a file id', () => {
    expect(photoViewUrl('1AbC_dEf-123456789xyz')).toBe('https://drive.google.com/file/d/1AbC_dEf-123456789xyz/view');
    expect(photoThumbUrl('1AbC_dEf-123456789xyz')).toBe('https://drive.google.com/thumbnail?id=1AbC_dEf-123456789xyz&sz=w240');
    expect(photoThumbUrl('1AbC_dEf-123456789xyz', 480)).toMatch(/sz=w480$/);
  });

  it('refuses anything that is not a file id', () => {
    for (const bad of ['', 'short', 'https://evil.example/x', '../../x?y=1', 'id with spaces', null]) {
      expect(isPhotoId(bad)).toBe(false);
      expect(photoViewUrl(bad)).toBe('');
      expect(photoThumbUrl(bad)).toBe('');
    }
  });
});
