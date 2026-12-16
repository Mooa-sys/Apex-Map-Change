import {
  allMaps,
  getRankedRotationMaps,
  rankedRotationConfig
} from './mapConfig';
import type { RankedSlot } from './rankedSchedule';

export type RotationEntry = {
  map: string;
  mapZh: string;
  start: string;
  end: string;
  startMs: number;
  endMs: number;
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
  checkedAt?: string;
  error: string | null;
  isStale: boolean;
};

export type DisplayLanguage = 'zh' | 'en';

export const LOCAL_ROTATION_SLOT_MINUTES = rankedRotationConfig.slotMinutes;
const SLOT_MS = LOCAL_ROTATION_SLOT_MINUTES * 60 * 1000;
const UPCOMING_COUNT = rankedRotationConfig.upcomingCount;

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

// Never extrapolate beyond a published schedule. The next split may have a new pool.
export function rankedRotation(
  slots: RankedSlot[], now: number, fetchedAt: string, timeZone?: string
): RotationData | null {
  const index = slots.findIndex((slot) => slot.startMs <= now && now < slot.endMs);
  if (index < 0) return null;
  const clock = timeZone
    ? new Intl.DateTimeFormat('en-GB', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).format
    : (timestamp: number) => formatClock(new Date(timestamp));
  const [current, ...upcoming] = slots.slice(index).map((slot, i): RotationEntry => {
    const start = clock(slot.startMs);
    const end = clock(slot.endMs);
    return {
      ...slot, mapZh: getLocalizedMapName(slot.map), start, end,
      status: i === 0 ? 'current' : 'upcoming',
      relativeText: i === 0 ? formatCountdown(Math.ceil((slot.endMs - now) / 60_000)) : '',
      ...(i === 0 ? { endsAt: end } : { startsAt: start })
    };
  });
  return { title: 'Apex Legends Status · Ranked', current, upcoming, fetchedAt };
}

export function minutesUntilRangeEnd(now: Date, start: string, end: string): number {
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const startMinutes = clockToMinutes(start);
  const endMinutes = clockToMinutes(end);
  const wrapsMidnight = endMinutes <= startMinutes;

  if (wrapsMidnight) {
    if (nowMinutes >= startMinutes) return 24 * 60 - nowMinutes + endMinutes;
    return endMinutes - nowMinutes;
  }

  if (nowMinutes <= endMinutes) return endMinutes - nowMinutes;
  return 24 * 60 - nowMinutes + endMinutes;
}

export function formatTimer(milliseconds: number): string {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(twoDigits)
    .join(':');
}

export function formatDay(timestamp: number, now: number, language: DisplayLanguage): string {
  const date = new Date(timestamp);
  const difference = localDayNumber(date) - localDayNumber(new Date(now));
  if (difference === 0) return language === 'zh' ? '今天' : 'Today';
  if (difference === 1) return language === 'zh' ? '明天' : 'Tomorrow';
  if (difference === -1) return language === 'zh' ? '昨天' : 'Yesterday';
  return `${twoDigits(date.getMonth() + 1)}/${twoDigits(date.getDate())}`;
}

// Compare local calendar dates even when a daylight saving change shortens or extends a day.
function localDayNumber(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

export function formatCountdown(minutes: number, language: DisplayLanguage = 'zh'): string {
  if (language === 'en') return formatCountdownEn(minutes);
  if (minutes <= 0) return '即将切换';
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

function formatCountdownEn(minutes: number): string {
  if (minutes <= 0) return 'Switching soon';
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
  const match = range.match(/(\d{1,2}:\d{2})\s*(?:-|to)\s*(\d{1,2}:\d{2})/i);
  if (!match) return null;
  return {
    start: normalizeClock(match[1]),
    end: normalizeClock(match[2])
  };
}

export function clockToMinutes(clock: string): number {
  const [hours, minutes] = clock.split(':').map(Number);
  return hours * 60 + minutes;
}

function createRotationEntry(
  slot: number,
  now: Date,
  status: RotationEntry['status']
): RotationEntry {
  const map = LOCAL_ROTATION_MAPS[positiveModulo(slot, LOCAL_ROTATION_MAPS.length)];
  const startMs = LOCAL_ROTATION_ANCHOR.getTime() + slot * SLOT_MS;
  const endMs = startMs + SLOT_MS;
  const start = formatClock(new Date(startMs));
  const end = formatClock(new Date(endMs));
  const relativeText =
    status === 'current'
      ? formatCountdown(Math.ceil((endMs - now.getTime()) / 60_000))
      : '';

  return {
    map: map.map,
    mapZh: map.mapZh,
    start,
    end,
    startMs,
    endMs,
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

function twoDigits(value: number): string {
  return value.toString().padStart(2, '0');
}

function formatClock(date: Date): string {
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

function normalizeClock(clock: string): string {
  const [hours, minutes] = clock.split(':');
  return `${hours.padStart(2, '0')}:${minutes}`;
}
