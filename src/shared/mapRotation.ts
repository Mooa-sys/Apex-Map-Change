import {
  allMaps,
  getRankedRotationMaps,
  rankedRotationConfig
} from './mapConfig';

export type RotationEntry = {
  map: string;
  mapZh: string;
  start: string;
  end: string;
  status: 'current' | 'upcoming';
  relativeText: string;
  startsAt?: string;
  endsAt?: string;
};

export type RotationData = {
  title: string;
  current: RotationEntry;
  upcoming: RotationEntry[];
  fetchedAt: string;
};

export type RotationResponse = {
  data: RotationData | null;
  error: string | null;
  isStale: boolean;
};

export type DisplayLanguage = 'zh' | 'en';

export const LOCAL_ROTATION_SLOT_MINUTES = rankedRotationConfig.slotMinutes;
const SLOT_MS = LOCAL_ROTATION_SLOT_MINUTES * 60 * 1000;
const UPCOMING_COUNT = rankedRotationConfig.upcomingCount;
const USE_SECONDS_IN_CLOCK = SLOT_MS < 60_000;

export const LOCAL_ROTATION_TITLE = rankedRotationConfig.title;
export const LOCAL_ROTATION_ANCHOR = rankedRotationConfig.anchor;

const LOCAL_ROTATION_MAPS = getRankedRotationMaps();

const MAP_NAMES_ZH: Record<string, string> = Object.fromEntries(
  allMaps.map(({ map, mapZh }) => [map, mapZh])
);

export function getLocalizedMapName(map: string): string {
  return MAP_NAMES_ZH[map] ?? map;
}

export function formatMapName(map: string, language?: DisplayLanguage): string {
  const zh = getLocalizedMapName(map);
  if (language === 'zh') return zh;
  if (language === 'en') return map;
  return zh === map ? map : `${zh} / ${map}`;
}

export function getLocalMapRotation(now = new Date()): RotationData {
  const currentSlot = getSlotIndex(now);
  const current = createRotationEntry(currentSlot, now, 'current');
  const upcoming = Array.from({ length: UPCOMING_COUNT }, (_, index) =>
    createRotationEntry(currentSlot + index + 1, now, 'upcoming')
  );

  return {
    title: LOCAL_ROTATION_TITLE,
    current,
    upcoming,
    fetchedAt: now.toISOString()
  };
}

export function millisecondsUntilRangeEnd(now: Date, start: string, end: string): number {
  const nowClockMs =
    ((now.getHours() * 60 + now.getMinutes()) * 60 + now.getSeconds()) * 1000 + now.getMilliseconds();
  const startClockMs = clockToMilliseconds(start);
  const endClockMs = clockToMilliseconds(end);
  const wrapsMidnight = endClockMs <= startClockMs;
  const endAt = new Date(now);
  const { hours: endHours, minutes: endMins, seconds: endSecs } = parseClockParts(end);

  endAt.setHours(endHours, endMins, endSecs, 0);

  if (wrapsMidnight) {
    if (nowClockMs >= startClockMs) {
      endAt.setDate(endAt.getDate() + 1);
    }
  }

  return Math.max(0, endAt.getTime() - now.getTime());
}

export function secondsUntilRangeEnd(now: Date, start: string, end: string): number {
  return Math.ceil(millisecondsUntilRangeEnd(now, start, end) / 1000);
}

export function minutesUntilRangeEnd(now: Date, start: string, end: string): number {
  return Math.ceil(millisecondsUntilRangeEnd(now, start, end) / 60_000);
}

export function formatCountdown(seconds: number, language: DisplayLanguage = 'zh'): string {
  if (language === 'en') return formatCountdownEn(seconds);
  if (seconds <= 0) return '即将切换';
  if (seconds < 60) return `${seconds}秒后切换`;
  const minutes = Math.ceil(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [
    days ? `${days}天` : '',
    hours ? `${hours}小时` : '',
    mins ? `${mins}分` : ''
  ].filter(Boolean);
  return `${parts.join('') || '不到1分'}后切换`;
}

function formatCountdownEn(seconds: number): string {
  if (seconds <= 0) return 'Switching soon';
  if (seconds < 60) return `Switches in ${seconds}s`;
  const minutes = Math.ceil(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  const parts = [
    days ? `${days}d` : '',
    hours ? `${hours}h` : '',
    mins ? `${mins}m` : ''
  ].filter(Boolean);
  return `Switches in ${parts.join(' ') || '<1m'}`;
}

export function parseClockRange(range: string): { start: string; end: string } | null {
  const match = range.match(/(\d{1,2}:\d{2}(?::\d{2})?)\s*(?:-|to)\s*(\d{1,2}:\d{2}(?::\d{2})?)/i);
  if (!match) return null;
  return {
    start: normalizeClock(match[1]),
    end: normalizeClock(match[2])
  };
}

export function clockToMinutes(clock: string): number {
  const { hours, minutes } = parseClockParts(clock);
  return hours * 60 + minutes;
}

export function clockToMilliseconds(clock: string): number {
  const { hours, minutes, seconds } = parseClockParts(clock);
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
}

function createRotationEntry(
  slot: number,
  now: Date,
  status: RotationEntry['status']
): RotationEntry {
  const map = LOCAL_ROTATION_MAPS[positiveModulo(slot, LOCAL_ROTATION_MAPS.length)];
  const startAt = new Date(LOCAL_ROTATION_ANCHOR.getTime() + slot * SLOT_MS);
  const endAt = new Date(startAt.getTime() + SLOT_MS);
  const start = formatClock(startAt);
  const end = formatClock(endAt);
  const relativeText =
    status === 'current'
      ? formatCountdown(Math.ceil((endAt.getTime() - now.getTime()) / 1000))
      : '';

  return {
    map: map.map,
    mapZh: map.mapZh,
    start,
    end,
    status,
    relativeText,
    ...(status === 'current' ? { endsAt: end } : { startsAt: start })
  };
}

function getSlotIndex(now: Date): number {
  return Math.floor((now.getTime() - LOCAL_ROTATION_ANCHOR.getTime()) / SLOT_MS);
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

function formatClock(date: Date): string {
  const hours = date.getHours().toString().padStart(2, '0');
  const minutes = date.getMinutes().toString().padStart(2, '0');
  if (!USE_SECONDS_IN_CLOCK) {
    return `${hours}:${minutes}`;
  }
  return `${hours}:${minutes}:${date.getSeconds().toString().padStart(2, '0')}`;
}

function normalizeClock(clock: string): string {
  const { hours, minutes, seconds, hasSeconds } = parseClockParts(clock);
  const normalizedHours = hours.toString().padStart(2, '0');
  const normalizedMinutes = minutes.toString().padStart(2, '0');
  if (!hasSeconds) {
    return `${normalizedHours}:${normalizedMinutes}`;
  }
  return `${normalizedHours}:${normalizedMinutes}:${seconds.toString().padStart(2, '0')}`;
}

function parseClockParts(clock: string): { hours: number; minutes: number; seconds: number; hasSeconds: boolean } {
  const [hoursText = '0', minutesText = '0', secondsText] = clock.split(':');
  return {
    hours: Number(hoursText),
    minutes: Number(minutesText),
    seconds: Number(secondsText ?? '0'),
    hasSeconds: secondsText !== undefined
  };
}
