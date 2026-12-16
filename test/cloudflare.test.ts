import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../workers/tracker-proxy/src/index';
import { RANKED_URL } from '../src/shared/rankedSchedule';

const start = Date.UTC(2026, 5, 17, 15, 30);
const span = 270 * 60_000;
const cron = Date.UTC(2026, 5, 18, 1);
const rows = Array.from({ length: 9 }, (_, i) => {
  const from = start + i * span;
  const map = ['Olympus', 'Storm Point', 'E-District'][i % 3];
  return `<h3>${map}</h3><p><span data-tz="${from / 1000}"></span>
    <span data-tz="${(from + span) / 1000}"></span></p>`;
});
const page = '<h1>Battle royale ranked map rotation</h1>' + rows.join('');

function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(start);
  const download = vi.fn<typeof fetch>(async () => new Response(page));
  vi.stubGlobal('fetch', download);
  const store = new Map<string, string>();
  const kv = {
    get: vi.fn(async (key: string, type: string) => {
      const raw = store.get(key);
      return raw && type === 'json' ? JSON.parse(raw) : null;
    }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); })
  };
  const env = { RANKED_SCHEDULE: kv, TRACKER_GG_API_KEY: '' };
  const read = (path = '/api/ranked') => worker.fetch(new Request('https://worker.invalid' + path), env);
  const scheduled = () => worker.scheduled({ scheduledTime: Date.now(), cron: '0 1 * * *' }, env);
  return { read, scheduled, download, kv };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('ranked Worker', () => {
  it('loads once, returns Beijing clocks and advances from KV at the exact published boundary', async () => {
    const { read, download, kv } = setup();
    const first = await read();
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    const fetchedAt = new Date(start).toISOString();
    const next = {
      map: 'Storm Point', startMs: start + span, endMs: start + 2 * span, start: '04:00', end: '08:30'
    };
    const body = await first.json();
    expect(body).toMatchObject({
      isStale: false, error: null,
      data: {
        fetchedAt,
        current: { map: 'Olympus', startMs: start, endMs: start + span, start: '23:30', end: '04:00' }
      }
    });
    expect(body.data.upcoming[0]).toMatchObject(next);
    vi.setSystemTime(start + span);
    expect(await (await read('/api/ranked?force=true')).json()).toMatchObject({ data: { fetchedAt, current: next } });
    expect(kv.put).toHaveBeenCalledTimes(1);
    expect(download).toHaveBeenCalledTimes(1);
    expect(String(download.mock.calls[0][0])).toBe(RANKED_URL);
  });

  it('refreshes at 01:00 UTC and preserves the last good snapshot on a failed run', async () => {
    const { read, scheduled, download, kv } = setup();
    await read();
    vi.setSystemTime(cron);
    await scheduled();
    const fetchedAt = new Date(cron).toISOString();
    expect(await (await read()).json()).toMatchObject({ data: { fetchedAt } });
    vi.setSystemTime(cron + 86_400_000);
    download.mockResolvedValueOnce(new Response('<main>Temporarily unavailable</main>'));
    await expect(scheduled()).rejects.toThrow();
    vi.setSystemTime(Date.now() + 3 * 60_000);
    expect(await (await read()).json()).toMatchObject({ data: { fetchedAt }, isStale: true });
    expect(kv.put).toHaveBeenCalledTimes(2);
    expect(download).toHaveBeenCalledTimes(3);
  });

  it('returns 503 when the schedule has expired and cannot be refreshed', async () => {
    const { read, download } = setup();
    await read();
    vi.setSystemTime(start + rows.length * span);
    download.mockRejectedValue(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await read();
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ data: null });
    expect(download).toHaveBeenCalledTimes(2);
  });

  it('keeps the health and ranked stats endpoints independent of map storage', async () => {
    const { read, download, kv } = setup();
    expect(await (await read('/health')).json()).toMatchObject({ ok: true });
    download.mockResolvedValueOnce(new Response(
      '<b>750</b> Predators <abbr>tracked</abbr>' +
      '<span>Estimated masters players</span><strong>1,000</strong><span>Pred cutoff</span><strong>42,000</strong>'
    ));
    expect(await (await read('/ranked-stats')).json()).toMatchObject({
      masterPlayers: 1750, predatorPlayers: 750, predatorCutoffRp: 42000
    });
    expect(kv.get).not.toHaveBeenCalled();
  });
});
