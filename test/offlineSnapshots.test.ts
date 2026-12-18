import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { createMapService, downloadSchedule } from '../src/main/mapService';
import { createRankedStatsService } from '../src/main/rankedStats';
import { STATS_MAX_AGE_MS } from '../src/shared/rankedStats';

const hour = 3_600_000;
const now = Date.UTC(2026, 4, 15, 9);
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
  const mapBundle = join(folder, 'ranked.json');
  const mapCache = join(folder, 'cached-ranked.json');
  const files = { bundledFile: join(folder, 'stats.json'), cacheFile: join(folder, 'cached-stats.json') };
  vi.stubEnv('APEX_RANKED_API_URL', '');
  vi.stubEnv('APEX_GITCODE_REPO', 'owner/apex-data');
  onTestFinished(async () => {
    vi.unstubAllEnvs();
    for (const path of [mapBundle, mapCache, files.bundledFile, files.cacheFile]) await rm(path, { force: true });
    await rmdir(folder);
  });
  const clock = vi.fn(() => now);
  const request = vi.fn<typeof fetch>(async url => {
    if (String(url).includes('workers.dev')) throw new DOMException('timed out', 'TimeoutError');
    return new Response(null, { status: 429 });
  });
  const openMaps = () => createMapService(mapCache,
    (url, timeout) => downloadSchedule(request, url, timeout), clock, mapBundle);
  const openStats = () => createRankedStatsService(request, clock, files);
  return { mapBundle, statsBundle: files.bundledFile, clock, request, openMaps, openStats };
}

describe('offline snapshots', () => {
  it('selects the active bundled slot on a cold start, then prefers a refreshed schedule', async () => {
    const { mapBundle, openMaps, request } = await setup();
    await writeFile(mapBundle, JSON.stringify(ranked));
    const service = openMaps();
    expect(await service.getRotation()).toMatchObject({ isStale: true, data: { current: { map: 'E-District' } } });
    expect(request).toHaveBeenCalledTimes(2);
    request.mockResolvedValueOnce(Response.json({
      ...ranked, data: { fetchedAt: new Date(now).toISOString(), upcoming: [],
        current: { map: 'Storm Point', startMs: now, endMs: now + hour } }
    }));
    expect(await service.getRotation(true)).toMatchObject({ isStale: false, data: { current: { map: 'Storm Point' } } });
    expect(await openMaps().getRotation()).toMatchObject({ isStale: true, data: { current: { map: 'Storm Point' } } });
  });

  it('uses bundled stats only as stale data and keeps the newer online result across an offline restart', async () => {
    const { statsBundle, openStats, request, clock } = await setup();
    await writeFile(statsBundle, JSON.stringify(stats));
    const getStats = openStats();
    expect(await getStats()).toMatchObject({ isStale: true, data: { masterPlayers: 100 } });
    expect(request).toHaveBeenCalledTimes(2);
    const timestamp = new Date(now).toISOString();
    request.mockResolvedValueOnce(Response.json({ ...stats, fetchedAt: timestamp, updatedAt: timestamp, masterPlayers: 120 }));
    expect(await getStats(true)).toMatchObject({ isStale: false, data: { masterPlayers: 120 } });
    expect(await openStats()()).toMatchObject({ isStale: true, data: { masterPlayers: 120 } });
    clock.mockReturnValue(now + STATS_MAX_AGE_MS);
    expect((await openStats()()).data).toBeNull();
  });

  it('never extends a bundled schedule past its last slot or stats to 24 hours', async () => {
    const { mapBundle, statsBundle, openMaps, openStats, clock } = await setup();
    await writeFile(mapBundle, JSON.stringify(ranked));
    await writeFile(statsBundle, JSON.stringify(stats));
    clock.mockReturnValue(now + hour);
    expect((await openMaps().getRotation()).data).toBeNull();
    clock.mockReturnValue(Date.parse(fetchedAt) + STATS_MAX_AGE_MS);
    expect((await openStats()()).data).toBeNull();
  });

  it('ignores malformed JSON and invalid data in bundled files', async () => {
    const { mapBundle, statsBundle, openMaps, openStats } = await setup();
    for (const [mapText, statsText] of [
      ['{', '{'],
      [JSON.stringify({ ...ranked, data: { ...ranked.data, current: null } }), JSON.stringify({ ...stats, masterPlayers: -1 })]
    ]) {
      await writeFile(mapBundle, mapText);
      await writeFile(statsBundle, statsText);
      expect((await openMaps().getRotation()).data).toBeNull();
      expect((await openStats()()).data).toBeNull();
    }
  });
});
