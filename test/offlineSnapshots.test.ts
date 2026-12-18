import { mkdtemp, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createMapService, downloadSchedule } from '../src/main/mapService';
import { createRankedStatsService } from '../src/main/rankedStats';
import { STATS_MAX_AGE_MS } from '../src/shared/rankedStats';

const hour = 3_600_000;
const now = Date.UTC(2026, 4, 15, 9, 10);
const fetchedAt = new Date(now - hour).toISOString();
const ranked = {
  data: {
    fetchedAt,
    current: { map: 'Olympus', startMs: now - hour, endMs: now },
    upcoming: [{ map: 'E-District', startMs: now, endMs: now + hour }]
  },
  isStale: false, error: null
};
const stats = {
  masterPlayers: 100, predatorPlayers: 20, totalPlayers: 5000, predatorCutoffRp: 16_000,
  source: 'apexlegendsstatus.com', season: 29, split: 1, fetchedAt, updatedAt: fetchedAt, isStale: false
};

async function setup() {
  const folder = await mkdtemp(join(tmpdir(), 'apex-offline-'));
  const mapCache = join(folder, 'ranked.json');
  const statsCache = join(folder, 'stats.json');
  vi.stubEnv('APEX_RANKED_API_URL', '');
  vi.stubEnv('APEX_CNB_REPO', '');
  vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    for (const path of [mapCache, statsCache]) await rm(path, { force: true });
    await rmdir(folder);
  });
  const clock = vi.fn(() => now);
  const request = vi.fn<typeof fetch>(async url => {
    if (String(url).includes('workers.dev')) throw new DOMException('timed out', 'TimeoutError');
    return new Response(null, { status: 429 });
  });
  const openMaps = () => createMapService(mapCache,
    (url, timeout) => downloadSchedule(request, url, timeout), clock);
  const openStats = () => createRankedStatsService(request, clock, { cacheFile: statsCache });
  return { folder, mapCache, statsCache, clock, request, openMaps, openStats };
}

describe('local cache when both online sources are unavailable', () => {
  it('shows no data on a first offline launch and lets manual refresh populate both caches', async () => {
    const { folder, openMaps, openStats, request } = await setup();
    const service = openMaps();
    const getStats = openStats();
    expect(await service.getRotation()).toMatchObject({ data: null, isStale: false, error: 'ranked-sync-unavailable' });
    expect(await getStats()).toEqual({ data: null, isStale: false });
    expect(request).toHaveBeenCalledTimes(4);
    expect(await readdir(folder)).toEqual([]);

    request.mockResolvedValueOnce(Response.json(ranked)).mockResolvedValueOnce(Response.json(stats));
    expect(await service.getRotation(true)).toMatchObject({ isStale: false, data: { current: { map: 'E-District' } } });
    expect(await getStats(true)).toMatchObject({ isStale: false, data: { masterPlayers: 100 } });
    expect((await readdir(folder)).sort()).toEqual(['ranked.json', 'stats.json']);
  });

  it('reads validated local data across an offline restart and stops displaying it at expiry', async () => {
    const { openMaps, openStats, request, clock } = await setup();
    clock.mockReturnValue(now - hour);
    request.mockResolvedValueOnce(Response.json(ranked)).mockResolvedValueOnce(Response.json(stats));
    expect((await openMaps().getRotation()).data?.current.map).toBe('Olympus');
    expect((await openStats()()).data?.masterPlayers).toBe(100);

    clock.mockReturnValue(now);
    expect(await openMaps().getRotation()).toMatchObject({ isStale: true, data: { current: { map: 'E-District' } } });
    expect(await openStats()()).toMatchObject({ isStale: true, data: { masterPlayers: 100 } });
    clock.mockReturnValue(now + hour);
    expect((await openMaps().getRotation()).data).toBeNull();
    clock.mockReturnValue(Date.parse(fetchedAt) + STATS_MAX_AGE_MS);
    expect((await openStats()()).data).toBeNull();
  });

  it('ignores malformed JSON and invalid local data', async () => {
    const { mapCache, statsCache, openMaps, openStats } = await setup();
    for (const [mapText, statsText] of [
      ['{', '{'],
      [JSON.stringify({ fetchedAt, slots: [null, ...ranked.data.upcoming] }), JSON.stringify({ ...stats, masterPlayers: -1 })]
    ]) {
      await writeFile(mapCache, mapText);
      await writeFile(statsCache, statsText);
      expect((await openMaps().getRotation()).data).toBeNull();
      expect((await openStats()()).data).toBeNull();
    }
  });
});
