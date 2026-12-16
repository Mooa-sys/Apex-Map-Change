import { describe, expect, it } from 'vitest';
import {
  formatCountdown,
  formatDay,
  formatMapName,
  formatTimer,
  getLocalMapRotation,
  minutesUntilRangeEnd,
  parseClockRange
} from '../src/shared/mapRotation';
import { allMaps, rankedRotationConfig } from '../src/shared/mapConfig';

describe('local map rotation', () => {
  it('keeps supported maps and three ranked rotation maps configurable', () => {
    expect(allMaps.map((map) => map.mapZh)).toEqual([
      '奥林匹斯',
      '残月',
      '诸王峡谷',
      '风暴点',
      '世界尽头',
      '电力区域'
    ]);
    expect(rankedRotationConfig.rankedMapNames).toEqual([
      'Broken Moon',
      'Storm Point',
      'Olympus'
    ]);
  });

  it('uses 2026-05-25 16:00 as Broken Moon anchor time', () => {
    const data = getLocalMapRotation(new Date(2026, 4, 25, 16, 0, 0));

    expect(data.title).toBe('本地排位地图轮换');
    expect(data.current.map).toBe('Broken Moon');
    expect(data.current.mapZh).toBe('残月');
    expect(data.current.start).toBe('16:00');
    expect(data.current.end).toBe('20:30');
    expect(data.upcoming.map((entry) => entry.map).slice(0, 3)).toEqual([
      'Storm Point',
      'Olympus',
      'Broken Moon'
    ]);
  });

  it('rotates every 4.5 hours in the configured order', () => {
    expect(getLocalMapRotation(new Date(2026, 4, 25, 20, 29)).current.map).toBe('Broken Moon');
    expect(getLocalMapRotation(new Date(2026, 4, 25, 20, 30)).current.map).toBe('Storm Point');
    expect(getLocalMapRotation(new Date(2026, 4, 26, 1, 0)).current.map).toBe('Olympus');
    expect(getLocalMapRotation(new Date(2026, 4, 26, 5, 30)).current.map).toBe('Broken Moon');
  });

  it('uses contiguous timestamps for a rotation spanning midnight', () => {
    const end = new Date(2026, 4, 26, 1).getTime();
    const { current, upcoming } = getLocalMapRotation(new Date(end - 1));
    expect(current.startMs).toBe(new Date(2026, 4, 25, 20, 30).getTime());
    expect(current.endMs).toBe(end);
    expect(upcoming[0].startMs).toBe(end);
    expect(getLocalMapRotation(new Date(end)).current).toMatchObject({
      map: upcoming[0].map,
      startMs: end,
      endMs: upcoming[0].endMs
    });
  });

  it('handles times before the anchor without breaking the cycle', () => {
    const data = getLocalMapRotation(new Date(2026, 4, 25, 15, 59));

    expect(data.current.map).toBe('Olympus');
    expect(data.current.start).toBe('11:30');
    expect(data.current.end).toBe('16:00');
    expect(data.upcoming[0].map).toBe('Broken Moon');
  });

  it('parses both From/to and compact clock ranges', () => {
    expect(parseClockRange('From 05:00 to 09:30, ends in 2 hours')).toEqual({
      start: '05:00',
      end: '09:30'
    });
    expect(parseClockRange('9:30-14:00')).toEqual({
      start: '09:30',
      end: '14:00'
    });
  });
});

describe('countdown helpers', () => {
  it('rounds remaining seconds up and stops at zero', () => {
    expect(formatTimer(4 * 3_600_000 + 30 * 60_000)).toBe('04:30:00');
    expect(formatTimer(59_001)).toBe('00:01:00');
    expect(formatTimer(1)).toBe('00:00:01');
    expect(formatTimer(0)).toBe('00:00:00');
    expect(formatTimer(-5_000)).toBe('00:00:00');
  });

  it('labels local calendar days across midnight and the new year', () => {
    const midnight = new Date(2027, 0, 1).getTime();
    expect(formatDay(midnight, midnight - 1, 'zh')).toBe('明天');
    expect(formatDay(midnight, midnight - 1, 'en')).toBe('Tomorrow');
    expect(formatDay(midnight - 1, midnight, 'zh')).toBe('昨天');
    expect(formatDay(midnight - 1, midnight, 'en')).toBe('Yesterday');
    expect(formatDay(midnight, midnight, 'zh')).toBe('今天');
    expect(formatDay(new Date(2027, 0, 1, 23, 59).getTime(), midnight, 'en')).toBe('Today');
    expect(formatDay(new Date(2027, 0, 3).getTime(), midnight, 'zh')).toBe('01/03');
  });

  it('counts down within a same-day range', () => {
    const now = new Date(2026, 4, 19, 8, 15);
    expect(minutesUntilRangeEnd(now, '05:00', '09:30')).toBe(75);
    expect(formatCountdown(75)).toBe('1小时15分后切换');
    expect(formatCountdown(75, 'en')).toBe('Switches in 1h 15m');
  });

  it('counts down across midnight', () => {
    const beforeMidnight = new Date(2026, 4, 19, 23, 45);
    const afterMidnight = new Date(2026, 4, 20, 2, 15);

    expect(minutesUntilRangeEnd(beforeMidnight, '23:00', '03:30')).toBe(225);
    expect(minutesUntilRangeEnd(afterMidnight, '23:00', '03:30')).toBe(75);
  });

  it('formats map names by selected language', () => {
    expect(formatMapName('Broken Moon', 'zh')).toBe('残月');
    expect(formatMapName('Broken Moon', 'en')).toBe('Broken Moon');
    expect(formatMapName('Broken Moon')).toBe('残月 / Broken Moon');
  });
});
