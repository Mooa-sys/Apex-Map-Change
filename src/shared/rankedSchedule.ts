import { allMaps } from './mapConfig';

export const RANKED_URL = 'https://apexlegendsstatus.com/current-map/battle_royale/ranked';
export type RankedSlot = { map: string; startMs: number; endMs: number };

function decodeText(text: string): string {
  return text
    .replace(/&#(x[\da-f]+|\d+);/gi, (_, code: string) =>
      String.fromCodePoint(Number(/^x/i.test(code) ? '0' + code : code))
    )
    .replace(/&(?:apos|rsquo|lsquo);|[‘’]/gi, "'")
    .replace(/&(?:hyphen|ndash|mdash);|[‐‑–—]/gi, '-')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

function mapKey(name: string): string {
  return name.toLowerCase().replace(/[ '_-]/g, '');
}

function mapName(value: unknown): string {
  const name = typeof value === 'string' ? decodeText(value) : '';
  if (
    !/^\p{L}[\p{L}\d '&._-]{0,39}$/u.test(name) ||
    name in Object.prototype ||
    /^(unknown|tbd|null|undefined|no data)$/i.test(name)
  ) {
    throw new Error('Invalid ranked map name');
  }
  const key = mapKey(name);
  return allMaps.find(({ map }) => mapKey(map) === key)?.map ?? name;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && Number.isFinite(new Date(value).getTime());
}

export function validateRankedSlots(value: unknown, now: number): RankedSlot[] {
  if (!Array.isArray(value)) throw new Error('Missing ranked schedule');

  const slots: RankedSlot[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') throw new Error('Invalid ranked slot');
    const { map, startMs, endMs } = item;
    if (!isTimestamp(startMs) || !isTimestamp(endMs) || startMs >= endMs) {
      throw new Error('Invalid ranked slot times');
    }
    const previous = slots.at(-1);
    if (previous && previous.endMs !== startMs) {
      throw new Error('Discontinuous ranked schedule');
    }
    slots.push({ map: mapName(map), startMs, endMs });
  }

  if (!slots.some(({ startMs, endMs }) => startMs <= now && now < endMs)) {
    throw new Error('Ranked schedule does not cover the current time');
  }
  return slots;
}

export function parseRankedPage(html: string, now: number): RankedSlot[] {
  const page = html.replace(/<!--[\s\S]*?-->|<(script|style|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  // The site's navigation has its own logo h1 outside the schedule.
  const content = page.match(/<main\b[^>]*>([\s\S]*?)<\/main\s*>/i)?.[1] ?? page;
  // Each h3 starts a full slot. The h4 preview cards repeat upcoming maps.
  const [header, ...rows] = content.split(/<h3\b[^>]*>/i);
  const title = header.match(/<h1\b[^>]*>([^<]*)<\/h1\s*>/i);
  if (
    !title ||
    !/^battle royale ranked map rotation$/i.test(decodeText(title[1])) ||
    content.match(/<h1\b/gi)?.length !== 1
  ) {
    throw new Error('Expected a battle royale ranked page');
  }

  const entries = rows.map((row) => {
    const pair = row.match(/^([^<]*)<\/h3\s*>\s*<p\b[^>]*>([\s\S]*?)<\/p\s*>/i);
    if (!pair || /<(?:h\d|p)\b/i.test(pair[2])) throw new Error('Missing ranked slot details');
    const tags = pair[2].match(/<[a-z][^>]*>/gi)?.join(' ') ?? '';
    const stamps = Array.from(
      tags.matchAll(/\sdata-tz\s*=\s*(["']?)(\d{10})\1(?=[\s/>])/gi),
      (match) => Number(match[2]) * 1000
    );
    if (stamps.length !== 2 || tags.match(/\sdata-tz\s*=/gi)?.length !== 2) {
      throw new Error('Expected two ranked slot timestamps');
    }
    return { map: pair[1], startMs: stamps[0], endMs: stamps[1] };
  });

  const slots = validateRankedSlots(entries, now);
  if (!slots.some(({ startMs }) => startMs > now) || slots.at(-1)!.endMs - now < 86_400_000) {
    throw new Error('Incomplete ranked schedule');
  }
  return slots;
}
