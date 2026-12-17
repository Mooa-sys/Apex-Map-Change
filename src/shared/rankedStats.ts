export const STATS_URL = 'https://apexlegendsstatus.com/game-stats/ranked-distribution';
export const SEASON_COUNTDOWN_URL = 'https://apexlegendsstatus.com/new-season-countdown';
export const RANKED_RESET_URL = 'https://apexranked.com/apex-ranked-reset';
export const STATS_INTERVAL_MS = 4 * 60 * 60_000;
export const STATS_MAX_AGE_MS = 24 * 60 * 60_000;

// The distribution and cutoff are usually published a few minutes past the hour.
export function nextStatsRun(now: number): number {
  const offset = 10 * 60_000;
  return (Math.floor((now - offset) / STATS_INTERVAL_MS) + 1) * STATS_INTERVAL_MS + offset;
}

// The distribution counts are distinct tiers in ALS's Battle Royale sample.
// Only the RP cutoff is platform-specific.
export type RankedStatsData = {
  masterPlayers: number;
  predatorPlayers: number;
  totalPlayers: number;
  predatorCutoffRp: number | null;
  /** Estimated first split of the following season, never a mid-season reset. */
  nextSeasonStartsAt?: string | null;
  season: number;
  split: number;
  updatedAt: string;
  fetchedAt: string;
  source: 'apexlegendsstatus.com';
};

export type RankedStatsResponse = {
  data: RankedStatsData | null;
  isStale: boolean;
};

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function timestamp(value: unknown): number {
  return typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)
    ? Date.parse(value) : NaN;
}

export function isPlausibleSeasonStart(value: unknown, now: number): value is string {
  if (typeof value !== 'string') return false;
  const start = timestamp(value);
  return start > now && start <= now + 150 * 86_400_000 &&
    new Date(start).toISOString().slice(0, 19) === value.slice(0, 19);
}

export function isRankedStatsData(value: unknown, now: number): value is RankedStatsData {
  if (!value || typeof value !== 'object') return false;
  const data = value as Partial<RankedStatsData>;
  const updated = timestamp(data.updatedAt);
  const fetched = timestamp(data.fetchedAt);
  return data.source === 'apexlegendsstatus.com' &&
    count(data.season) && data.season > 0 && count(data.split) && data.split > 0 &&
    count(data.totalPlayers) && data.totalPlayers > 0 &&
    count(data.masterPlayers) && count(data.predatorPlayers) &&
    data.masterPlayers + data.predatorPlayers <= data.totalPlayers &&
    (data.predatorCutoffRp === null || (count(data.predatorCutoffRp) && data.predatorCutoffRp > 0)) &&
    updated <= fetched + 60_000 && fetched <= now + 60_000 &&
    now - updated < STATS_MAX_AGE_MS && now - fetched < STATS_MAX_AGE_MS;
}
