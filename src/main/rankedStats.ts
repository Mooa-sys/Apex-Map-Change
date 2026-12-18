import { readFile } from 'node:fs/promises';
import {
  isRankedStatsData, nextStatsRun, STATS_INTERVAL_MS, type RankedStatsData, type RankedStatsResponse
} from '../shared/rankedStats';
import { DEFAULT_RANKED_API_URL } from './mapService';
import { readRankedSource } from './rankedSource';
import { saveRankedCache } from './rankedCache';

const STATS_API_URL = new URL('/api/ranked-stats', DEFAULT_RANKED_API_URL).href;
const CACHE_TTL = 5 * 60_000;

type StatsFiles = { cacheFile: string; bundledFile?: string };

async function readStoredStats(file: string, now: number): Promise<RankedStatsData | null> {
  try {
    // Bundled JSON uses the public API format. Always derive cache status locally.
    const { isStale, ...data } = JSON.parse(await readFile(file, 'utf8'));
    return isRankedStatsData(data, now) ? data : null;
  } catch {
    return null;
  }
}

export function createRankedStatsService(
  request: (url: string, init: RequestInit) => Promise<Response>,
  clock = Date.now,
  files?: StatsFiles
) {
  let cached: RankedStatsData | null = null;
  let stale = false;
  let checkedAt = 0;
  let nextPublication = 0;
  let pending: Promise<RankedStatsResponse> | undefined;

  function snapshot(now: number): RankedStatsResponse {
    if (!isRankedStatsData(cached, now)) return { data: null, isStale: false };
    const oldDistribution = now - Date.parse(cached.updatedAt) >= 2 * STATS_INTERVAL_MS;
    return { data: cached, isStale: stale || now >= nextPublication || oldDistribution };
  }

  async function read(url: string, timeoutMs: number) {
    const response = await request(url, {
      headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'omit',
      redirect: 'error', signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) throw new Error('Ranked stats unavailable');
    const body: unknown = await response.json();
    const now = clock();
    if (!isRankedStatsData(body, now) || !('isStale' in body) || typeof body.isStale !== 'boolean') {
      throw new Error('Invalid ranked stats');
    }
    if (isRankedStatsData(cached, now) && (Date.parse(body.updatedAt) < Date.parse(cached.updatedAt) ||
        Date.parse(body.fetchedAt) < Date.parse(cached.fetchedAt))) {
      throw new Error('Older ranked stats');
    }
    const { isStale, ...data } = body;
    return { data, isStale };
  }

  async function download(): Promise<RankedStatsResponse> {
    if (files && !isRankedStatsData(cached, clock())) {
      cached = await readStoredStats(files.cacheFile, clock());
      if (!cached && files.bundledFile) cached = await readStoredStats(files.bundledFile, clock());
    }
    try {
      const { data, isStale } = await readRankedSource(STATS_API_URL, 'stats.json', 10_000, read);
      cached = data;
      stale = isStale;
      checkedAt = clock();
      nextPublication = nextStatsRun(Date.parse(data.fetchedAt)) + 2 * 60_000;
      if (files) await saveRankedCache(files.cacheFile, data);
    } catch {
      stale = true;
    }
    return snapshot(clock());
  }

  return function getRankedStats(force = false): Promise<RankedStatsResponse> {
    if (pending) return pending;
    const now = clock();
    // A scheduled Worker snapshot can be hours old even on the first successful read.
    const publicationDue = checkedAt < nextPublication && now >= nextPublication;
    if (!force && !publicationDue && cached && now >= checkedAt && now - checkedAt < CACHE_TTL) {
      const result = snapshot(now);
      if (result.data) return Promise.resolve(result);
    }
    pending = download().finally(() => { pending = undefined; });
    return pending;
  };
}
