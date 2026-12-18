import {
  STATS_INTERVAL_MS, STATS_URL, RANKED_RESET_URL, SEASON_COUNTDOWN_URL,
  isPlausibleSeasonStart, isRankedStatsData, nextStatsRun, type RankedStatsData
} from '../../../src/shared/rankedStats';
import type { ScheduleStorage } from './rankedMaps';
import { parseSeasonCountdown } from './seasonCountdown';

const STATS_KEY = 'battle-royale-distribution:v1';
const CUTOFF_URL = 'https://apexlegendsstatus.com/points-for-predator';
export const STATS_CRON = '10 */4 * * *';

function currentSplit(html: string) {
  const match = html.match(/<option\b[^>]*\bselected\b[^>]*>\s*Current split \(Season (\d+) Split (\d+)\)\s*<\/option>/i);
  if (!match) throw new Error('Missing current ranked split');
  return { season: Number(match[1]), split: Number(match[2]) };
}

function updatedTime(text: string): string {
  const parts = text.match(/Updated\s+(\d{1,2}) ([A-Za-z]{3}) (\d{4}), (\d{2}):(\d{2}) UTC/);
  if (!parts) throw new Error('Missing ALS update time');
  const [, day, month, year, hour, minute] = parts;
  const index = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ').indexOf(month);
  const date = new Date(Date.UTC(+year, index, +day, +hour, +minute));
  if (index < 0 || date.getUTCDate() !== +day || date.getUTCMonth() !== index ||
      date.getUTCHours() !== +hour || date.getUTCMinutes() !== +minute) {
    throw new Error('Invalid ALS update time');
  }
  return date.toISOString();
}

function integer(text?: string): number {
  if (!text || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) throw new Error('Invalid ALS number');
  return Number(text.replace(/,/g, ''));
}

// Use the exact counts behind the chart. Rounding the two-decimal percentages
// back to player counts would be particularly inaccurate at the start of a split.
export function parseDistribution(html: string, now: number): RankedStatsData {
  const header = html.match(/Rank distribution \(Battle Royale\)\s*<span\b[^>]*>([^<]+)<\/span>/i)?.[1];
  const script = html.match(/<script\b[^>]*\bid=["']pfpData["'][^>]*>([\s\S]*?)<\/script>/i)?.[1];
  if (!header || !script) throw new Error('Missing Battle Royale distribution');
  const totalPlayers = integer(header.match(/UTC,\s*([\d,]+) ranked players/i)?.[1]);
  const { labels, counts } = JSON.parse(script)?.br ?? {};
  if (!Array.isArray(labels) || !Array.isArray(counts) || labels.length !== counts.length ||
      counts.some(n => !Number.isSafeInteger(n) || n < 0) ||
      counts.reduce((sum, n) => sum + n, 0) !== totalPlayers) {
    throw new Error('Inconsistent Battle Royale distribution');
  }
  function players(tier: string) {
    const index = labels.indexOf(tier);
    if (index < 0 || index !== labels.lastIndexOf(tier)) throw new Error('Missing or duplicate rank');
    return counts[index];
  }
  const result: RankedStatsData = {
    ...currentSplit(html), masterPlayers: players('Master'), predatorPlayers: players('Apex Predator'),
    totalPlayers, predatorCutoffRp: null, source: 'apexlegendsstatus.com',
    updatedAt: updatedTime(header), fetchedAt: new Date(now).toISOString()
  };
  if (!isRankedStatsData(result, now)) throw new Error('Invalid or expired distribution');
  return result;
}

// Read the live PC card, not the once-daily historical chart on the same page.
export function parsePcCutoff(html: string, distribution: RankedStatsData) {
  const { season, split } = currentSplit(html);
  const header = html.match(/Predator cap right now\s*<span\b[^>]*>([^<]+)<\/span>/i)?.[1];
  const age = Date.parse(distribution.fetchedAt) - Date.parse(updatedTime(header ?? ''));
  if (season !== distribution.season || split !== distribution.split || age < -60_000 || age >= 2 * STATS_INTERVAL_MS) {
    throw new Error('Predator cutoff is not current');
  }
  const card = html.match(/<div\b[^>]*class=["']pfp-card__plat["'][^>]*>\s*<span\b[^>]*><\/span>\s*PC\s*<\/div>\s*<div\b[^>]*class=["']pfp-card__val["'][^>]*>\s*([\d,]+)\s*<small>RP<\/small>/i);
  const rp = integer(card?.[1]);
  if (!Number.isSafeInteger(rp) || rp < 1) throw new Error('Invalid PC cutoff');
  return rp;
}

async function page(url: string, timeout = 12_000) {
  const response = await fetch(url, {
    headers: {
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'user-agent': 'ApexMapChange/3.0 (+https://github.com/Mooa-sys/apex-map-rotation-desktop-widget)'
    },
    signal: AbortSignal.timeout(timeout)
  });
  if (!response.ok) throw new Error('Stats source returned HTTP ' + response.status);
  return (await response.text()).replace(/<!--[\s\S]*?-->/g, '');
}

export async function updateRankedStats(storage: ScheduleStorage) {
  const distribution = await page(STATS_URL);
  const now = Date.now();
  const stats = parseDistribution(distribution, now);
  // If only the separate cutoff page is down, still publish valid player counts.
  try {
    stats.predatorCutoffRp = parsePcCutoff(await page(CUTOFF_URL), stats);
  } catch (error) {
    console.warn('PC cutoff unavailable', error);
  }
  const previous = await storage.get(STATS_KEY, 'json');
  if (isRankedStatsData(previous, now) && previous.updatedAt > stats.updatedAt) {
    throw new Error('Refusing an older ranked distribution');
  }
  // Finish the other ALS requests before fetching its countdown. The optional
  // cross-check runs against a different host and never supplies a date by itself.
  stats.nextSeasonStartsAt = null;
  try {
    const [als, reset] = await Promise.all([
      page(SEASON_COUNTDOWN_URL, 6_000), page(RANKED_RESET_URL, 6_000).catch(() => '')
    ]);
    stats.nextSeasonStartsAt = parseSeasonCountdown(als, reset, stats, Date.now());
  } catch (error) {
    console.warn('Season countdown unavailable', error);
  }
  await storage.put(STATS_KEY, JSON.stringify(stats));
  return stats;
}

export async function readRankedStats(storage: ScheduleStorage) {
  return rankedStatsResponse(await storage.get(STATS_KEY, 'json'));
}

export function rankedStatsResponse(value: unknown, now = Date.now()) {
  if (!isRankedStatsData(value, now)) return null;
  const expected = nextStatsRun(Date.parse(value.fetchedAt));
  const sinceUpdate = now - Date.parse(value.updatedAt);
  const isStale = now > expected + 2 * 60_000 || sinceUpdate >= 2 * STATS_INTERVAL_MS;
  const nextSeasonStartsAt = isPlausibleSeasonStart(value.nextSeasonStartsAt, now)
    ? value.nextSeasonStartsAt : null;
  return { ...value, nextSeasonStartsAt, isStale };
}
