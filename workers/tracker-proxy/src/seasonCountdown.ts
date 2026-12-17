import { isPlausibleSeasonStart, type RankedStatsData } from '../../../src/shared/rankedStats';

type Split = Pick<RankedStatsData, 'season' | 'split'>;

// The first <time> on this page is the start of the current split. Only the
// NEXT RESET row can corroborate a new season, and only during the second split.
function resetDisagrees(html: string, current: Split, start: number): boolean {
  if (current.split !== 2) return false;
  const rows = html.replace(/<(script|style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const split = rows.match(/<dt\b[^>]*>\s*CURRENT\s+SPLIT\s*<\/dt>\s*<dd\b[^>]*>\s*<b>\s*Season\s+(\d+)\s+Split\s+(\d+)\s*<\/b>/i);
  if (!split || +split[1] !== current.season || +split[2] !== current.split) return false;
  const reset = rows.match(/<dt\b[^>]*>\s*NEXT\s+RESET\s*<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/i)?.[1];
  const date = reset?.match(/<time\b[^>]*\sdatetime=["']([^"']*)["']/i)?.[1];
  if (date === undefined) return false;
  return !/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/.test(date)
    || Date.parse(date) !== start;
}

export function parseSeasonCountdown(als: string, reset: string, current: Split, now: number): string | null {
  // ALS also uses a site-logo H1, and repeats dates in metadata and navigation.
  const html = als.replace(/<!--[\s\S]*?-->|<(style|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const script = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  const headings = [...html.replace(script, '').matchAll(/<h1\b[^>]*>\s*Season\s+(\d+)\s*:\s*Split\s+(\d+)\s*<\/h1>/gi)];
  if (headings.length !== 1 || +headings[0][1] !== current.season + 1 || +headings[0][2] !== 1) return null;

  const timestamps: string[] = [];
  for (const [, code] of html.matchAll(script)) {
    const live = code.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, seconds] of live.matchAll(/^\s*let\s+startTime\s*=\s*(\d{10})\s*;/gm)) {
      timestamps.push(seconds);
    }
  }
  if (timestamps.length !== 1) return null;
  const start = Number(timestamps[0]) * 1000;
  const iso = new Date(start).toISOString();
  if (!isPlausibleSeasonStart(iso, now) || resetDisagrees(reset, current, start)) return null;
  return iso;
}
