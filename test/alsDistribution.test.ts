import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RANKED_RESET_URL, SEASON_COUNTDOWN_URL, STATS_INTERVAL_MS, STATS_URL, nextStatsRun
} from '../src/shared/rankedStats';
import worker from '../workers/tracker-proxy/src/index';
import { parseDistribution, parsePcCutoff, STATS_CRON } from '../workers/tracker-proxy/src/rankedStats';
import { parseSeasonCountdown } from '../workers/tracker-proxy/src/seasonCountdown';

const now = Date.UTC(2026, 11, 17, 4, 10);
const split = '<option value="/current" selected>Current split (Season 31 Split 2)</option>';
const label = '17 Dec 2026, 04:03 UTC';
const chart = {
  labels: ['Apex Predator', 'Diamond I', 'Master'],
  values: [0.04, 99.96, 0], counts: [290, 732066, 0]
};
function distribution(br: unknown = chart) {
  return split + '<h2>Rank distribution (Battle Royale)<span class="pfp-section__hint">Updated ' +
    label + ', 732,356 ranked players in the ALS database</span></h2>' +
    '<script type="application/json" id="pfpData">' + JSON.stringify({ br, ar: { counts: [9] } }) + '</script>';
}
const platform = (name: string, value: string) =>
  '<div class="pfp-card__plat"><span class="icon"></span>' + name + '</div>' +
  '<div class="pfp-card__val">' + value + '<small>RP</small></div>';
const cap = split + '<h2>Predator cap right now<span>Updated ' + label + '</span></h2>' +
  platform('PlayStation', '18,000') + platform('PC', '16,000') + platform('Xbox', '17,000');
const countdown = '<title>Season 32: Split 1 countdown</title><h1>Site logo</h1>' +
  '<h1 style="font-weight: 600;">Season 32: Split 1</h1>' +
  '<script>\nlet startTime = 1802196000; // Unix seconds\n</script>';
const reset = '<dl><dt>CURRENT SPLIT</dt><dd><b>Season 31 Split 2</b>' +
  '<span>Started <time datetime="2026-12-15T10:00:00-08:00">Tuesday</time></span></dd>' +
  '<dt>NEXT RESET</dt><dd><b><time datetime="2027-02-09T10:00:00-08:00">Tuesday</time></b></dd></dl>';
const nextSeason = '2027-02-09T18:00:00.000Z';
const current = { season: 31, split: 2 };

function setup() {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
  const store = new Map<string, string>();
  const kv = {
    get: vi.fn(async (key: string) => JSON.parse(store.get(key) ?? 'null')),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); })
  };
  const pages = new Map([
    [STATS_URL, distribution()], ['https://apexlegendsstatus.com/points-for-predator', cap],
    [SEASON_COUNTDOWN_URL, countdown], [RANKED_RESET_URL, reset]
  ]);
  const download = vi.fn<typeof fetch>(async url => new Response(pages.get(String(url))));
  vi.stubGlobal('fetch', download);
  const env = { RANKED_SCHEDULE: kv };
  const read = (method = 'GET') =>
    worker.fetch(new Request('https://example.invalid/api/ranked-stats?force=true', { method }), env);
  const run = (cron = STATS_CRON) => worker.scheduled({ cron, scheduledTime: Date.now() }, env);
  return { run, read, kv, download, pages };
}

describe('Apex Legends Status ranked distribution', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('uses the two independent BR counts, not rounded shares, daily chart or PC rank totals', () => {
    const stats = parseDistribution(distribution(), now);
    expect(stats).toMatchObject({
      masterPlayers: 0, predatorPlayers: 290, totalPlayers: 732356, season: 31, split: 2,
      updatedAt: '2026-12-17T04:03:00.000Z', fetchedAt: '2026-12-17T04:10:00.000Z'
    });
    expect(parseDistribution(distribution({ ...chart, counts: [902, 731450, 4] }), now))
      .toMatchObject({ masterPlayers: 4, predatorPlayers: 902 });
    expect(parsePcCutoff(cap, stats)).toBe(16000);
    expect(() => parsePcCutoff(cap.replace('Split 2', 'Split 1'), stats)).toThrow();
    expect(() => parsePcCutoff(cap.replace('PC', 'Switch'), stats)).toThrow();
  });

  it('rejects missing, ambiguous, invalid or stale chart data', () => {
    for (const invalid of [
      '<html>Blocked</html>', distribution(null), distribution().replace('selected', ''),
      distribution().replace('Master', 'Diamond II'), distribution().replace('Diamond I', 'Master'),
      distribution().replace('732,356', '732,350'), distribution({ ...chart, counts: [-1, 732357, 0] }),
      distribution().replace(label, '19 Dec 2026, 04:00 UTC'),
      distribution().replace(label, '16 Dec 2026, 04:10 UTC')
    ]) expect(() => parseDistribution(invalid, now)).toThrow();
  });

  it('requires one ALS countdown to the first split of the following season', () => {
    expect(parseSeasonCountdown(countdown, reset, current, now)).toBe(nextSeason);
    expect(parseSeasonCountdown('', reset, current, now)).toBeNull();
    for (const invalid of [
      '', countdown.replace('Season 32: Split 1</h1>', 'Season 31: Split 2</h1>'),
      countdown.replace('Season 32: Split 1</h1>', 'Season 33: Split 1</h1>'),
      countdown.replaceAll('Split 1', 'Split 2'), countdown.replaceAll('h1', 'h2'),
      countdown + '<h1>Season 31: Split 2</h1>', countdown + '<script>let startTime = 1802196000;</script>',
      countdown.replace('let startTime', '// let startTime'), countdown.replace('let startTime', 'let endTime'),
      countdown.replace('1802196000', '1802196000000'), countdown.replace('1802196000', String(now / 1000)),
      countdown.replace('1802196000', String(now / 1000 + 151 * 86_400))
    ]) expect(parseSeasonCountdown(invalid, '', current, now)).toBeNull();
  });

  it('uses NEXT RESET only to corroborate a matching second split', () => {
    const conflict = reset.replace('2027-02-09', '2027-02-10');
    expect(parseSeasonCountdown(countdown, conflict, current, now)).toBeNull();
    expect(parseSeasonCountdown(countdown, reset.replace('2027-02-09', 'invalid'), current, now)).toBeNull();
    expect(parseSeasonCountdown(countdown, '', current, now)).toBe(nextSeason);
    expect(parseSeasonCountdown(countdown, conflict.replace('Season 31', 'Season 30'), current, now)).toBe(nextSeason);
    expect(parseSeasonCountdown(countdown, conflict.replace('Split 2', 'Split 1'), current, now)).toBe(nextSeason);
    expect(parseSeasonCountdown(countdown, conflict.replace('Split 2', 'Split 1'),
      { season: 31, split: 1 }, now)).toBe(nextSeason);
  });

  it('runs six times daily and never downloads on client reads', async () => {
    const { read, run, download, kv } = setup();
    const config = JSON.parse(readFileSync('workers/tracker-proxy/wrangler.jsonc', 'utf8'));
    expect(config.triggers.crons).toEqual(['0 1 * * *', '10 */4 * * *']);
    expect(STATS_CRON).toBe('10 */4 * * *');
    expect(nextStatsRun(now - 1)).toBe(now);
    expect(nextStatsRun(now)).toBe(now + STATS_INTERVAL_MS);
    expect((await read()).status).toBe(503);
    expect((await read('POST')).status).toBe(405);
    await run('unrecognized');
    expect(download).not.toHaveBeenCalled();
    await run();
    expect(kv.put).toHaveBeenCalledOnce();
    expect(kv.put.mock.calls[0][0]).not.toBe('battle-royale-ranked:v1');
    const response = await read();
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toMatchObject({
      source: 'apexlegendsstatus.com', masterPlayers: 0, predatorPlayers: 290,
      predatorCutoffRp: 16000, nextSeasonStartsAt: nextSeason, isStale: false
    });
    await read();
    expect(download.mock.calls.map(args => args[0])).toEqual([
      STATS_URL, 'https://apexlegendsstatus.com/points-for-predator', SEASON_COUNTDOWN_URL, RANKED_RESET_URL
    ]);
  });

  it('serves valid stats without fetching or rewriting KV for older snapshots or an elapsed countdown', async () => {
    const { read, kv, download } = setup();
    const stats = parseDistribution(distribution(), now);
    kv.get.mockResolvedValueOnce(stats).mockResolvedValueOnce({
      ...stats, nextSeasonStartsAt: new Date(now + 60_000).toISOString()
    });
    expect(await (await read()).json()).toMatchObject({ masterPlayers: 0, nextSeasonStartsAt: null });
    vi.setSystemTime(now + 60_000);
    expect(await (await read()).json()).toMatchObject({ predatorPlayers: 290, nextSeasonStartsAt: null });
    expect(download).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });

  it.each([SEASON_COUNTDOWN_URL, RANKED_RESET_URL])('publishes the distribution when %s fails', async failed => {
    const { read, run, download, pages } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    download.mockImplementation(async url => {
      if (url === failed) throw new Error('offline');
      return new Response(pages.get(String(url)));
    });
    await run();
    expect(await (await read()).json()).toMatchObject({
      predatorPlayers: 290, masterPlayers: 0, predatorCutoffRp: 16000,
      nextSeasonStartsAt: failed === SEASON_COUNTDOWN_URL ? null : nextSeason
    });
  });

  it('keeps the last good snapshot on failures, marks it stale and eventually stops serving it', async () => {
    const { read, run, download, kv } = setup();
    await run();
    vi.setSystemTime(now + STATS_INTERVAL_MS + 3 * 60_000);
    download.mockResolvedValueOnce(new Response('error', { status: 500 }));
    await expect(run()).rejects.toThrow();
    download.mockResolvedValueOnce(new Response(distribution().replace('04:03 UTC', '02:03 UTC')));
    await expect(run()).rejects.toThrow();
    expect(kv.put).toHaveBeenCalledOnce();
    expect(await (await read()).json()).toMatchObject({ isStale: true, fetchedAt: new Date(now).toISOString() });
    vi.setSystemTime(now + 24 * 60 * 60_000);
    expect((await read()).status).toBe(503);
  });

  it('publishes counts without inventing RP when the PC page fails', async () => {
    const { read, run, download } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    download.mockResolvedValueOnce(new Response(distribution())).mockRejectedValueOnce(new Error('offline'));
    await run();
    expect(await (await read()).json()).toMatchObject({ masterPlayers: 0, predatorPlayers: 290, predatorCutoffRp: null });
  });
});
