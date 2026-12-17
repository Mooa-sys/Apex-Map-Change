import {
  isRankedStatsData, nextStatsRun, type RankedStatsData, type RankedStatsResponse
} from '../shared/rankedStats';
import { DEFAULT_RANKED_API_URL } from './mapService';

const STATS_API_URL = new URL('/api/ranked-stats', DEFAULT_RANKED_API_URL).href;
const CACHE_TTL = 5 * 60_000;

export function createRankedStatsService(
  request: (url: string, init: RequestInit) => Promise<Response>,
  clock = Date.now
) {
  let cached: RankedStatsData | null = null;
  let stale = false;
  let checkedAt = 0;
  let nextPublication = 0;
  let pending: Promise<RankedStatsResponse> | undefined;

  function snapshot(now: number): RankedStatsResponse {
    if (!isRankedStatsData(cached, now)) return { data: null, isStale: false };
    return { data: cached, isStale: stale || now >= nextPublication };
  }

  async function download(): Promise<RankedStatsResponse> {
    try {
      const response = await request(STATS_API_URL, {
        headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'omit',
        redirect: 'error', signal: AbortSignal.timeout(10_000)
      });
      if (!response.ok) throw new Error('Ranked stats unavailable');
      const body: unknown = await response.json();
      const now = clock();
      if (!isRankedStatsData(body, now) || !('isStale' in body) || typeof body.isStale !== 'boolean') {
        throw new Error('Invalid ranked stats');
      }
      const { isStale, ...data } = body;
      cached = data;
      stale = isStale;
      checkedAt = now;
      nextPublication = nextStatsRun(Date.parse(data.fetchedAt)) + 2 * 60_000;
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
