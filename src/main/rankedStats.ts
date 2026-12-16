import type { RankedStatsData, RankedStatsResponse } from '../shared/rankedStats';
import { DEFAULT_RANKED_API_URL } from './mapService';

const STATS_URL = new URL('/ranked-stats', DEFAULT_RANKED_API_URL).href;
const CACHE_TTL = 5 * 60_000;
const STALE_LIMIT = 30 * 60_000;

function validate(value: unknown, now: number): RankedStatsData {
  if (!value || typeof value !== 'object') throw new Error('Missing ranked stats');
  const { masterPlayers, predatorPlayers, predatorCutoffRp, fetchedAt } = value as Partial<RankedStatsData>;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && Number(n) >= 0;
  if (!count(masterPlayers) || !count(predatorPlayers) || predatorPlayers > 750 ||
      masterPlayers < predatorPlayers || !count(predatorCutoffRp) || !predatorCutoffRp ||
      typeof fetchedAt !== 'string' || !Number.isFinite(Date.parse(fetchedAt)) ||
      Date.parse(fetchedAt) > now + 60_000 || now - Date.parse(fetchedAt) >= STALE_LIMIT) {
    throw new Error('Invalid ranked stats');
  }
  return { masterPlayers, predatorPlayers, predatorCutoffRp, fetchedAt };
}

export function createRankedStatsService(
  request: (url: string, init: RequestInit) => Promise<Response>,
  clock = Date.now
) {
  let cached: RankedStatsData | null = null;
  let pending: Promise<RankedStatsResponse> | undefined;

  async function download(): Promise<RankedStatsResponse> {
    try {
      const response = await request(STATS_URL, {
        headers: { Accept: 'application/json' }, cache: 'no-store', credentials: 'omit',
        redirect: 'error', signal: AbortSignal.timeout(10_000)
      });
      if (!response.ok) throw new Error('Ranked stats unavailable');
      cached = validate(await response.json(), clock());
      return { data: cached, isStale: clock() - Date.parse(cached.fetchedAt) >= CACHE_TTL };
    } catch {
      if (cached && clock() - Date.parse(cached.fetchedAt) >= STALE_LIMIT) cached = null;
      return { data: cached, isStale: Boolean(cached) };
    }
  }

  return function getRankedStats(force = false): Promise<RankedStatsResponse> {
    if (pending) return pending;
    if (!force && cached && clock() - Date.parse(cached.fetchedAt) < CACHE_TTL) {
      return Promise.resolve({ data: cached, isStale: false });
    }
    pending = download().finally(() => { pending = undefined; });
    return pending;
  };
}
