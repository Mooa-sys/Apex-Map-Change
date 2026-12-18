import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createRankedStatsService } from '../src/main/rankedStats';
import { RankedStatsView, nextStatsCheck, seasonRemaining, statsCacheUntil } from '../src/renderer/src/RankedStats';
import { SEASON_COUNTDOWN_URL, STATS_MAX_AGE_MS, STATS_URL, type RankedStatsData } from '../src/shared/rankedStats';

const stats: RankedStatsData = {
  masterPlayers: 0, predatorPlayers: 290, totalPlayers: 732_356, predatorCutoffRp: 16_000,
  fetchedAt: '2026-05-15T08:27:00.000Z', updatedAt: '2026-05-15T08:00:00.000Z',
  source: 'apexlegendsstatus.com', season: 29, split: 2
};
const payload = { ...stats, isStale: false };
const now = Date.parse(stats.fetchedAt);

describe('season stats', () => {
  it('only reports cached stats to settings until their earliest expiration', () => {
    expect(statsCacheUntil()).toBe(0);
    expect(statsCacheUntil({ data: null, isStale: true })).toBe(0);
    expect(statsCacheUntil({ data: stats, isStale: false })).toBe(0);
    expect(statsCacheUntil({ data: stats, isStale: true })).toBe(Date.parse(stats.updatedAt) + STATS_MAX_AGE_MS);
  });

  it('keeps exact days, hours and minutes visible until the countdown ends', () => {
    expect(seasonRemaining(86_400_000, 'zh')).toBe('1 天 0 小时');
    expect(seasonRemaining(3_600_000, 'zh')).toBe('1 小时 0 分钟');
    expect(seasonRemaining(60_000, 'zh')).toBe('1 分钟');
    expect(seasonRemaining(1, 'en')).toBe('1m');
    expect(seasonRemaining(0, 'en')).toBeNull();
    expect(seasonRemaining(-1, 'zh')).toBeNull();
  });

  it('labels the next season as an estimate and hides bad or expired dates without losing stats', () => {
    const render = (nextSeasonStartsAt: string | null, language: 'zh' | 'en' = 'zh') =>
      renderToStaticMarkup(createElement(RankedStatsView, {
        language, now, data: { ...stats, nextSeasonStartsAt }, loading: false, retry: vi.fn()
      }));
    const start = new Date(now + 44 * 3_600_000).toISOString();
    expect(render(start)).toContain('S30 预计开启');
    expect(render(start)).toContain('1 天 20 小时');
    expect(render(start)).toContain(SEASON_COUNTDOWN_URL);
    expect(render(start, 'en')).toContain('S30 estimated start');
    for (const bad of [null, 'invalid', '2026-06-31T03:30:00.000Z', stats.fetchedAt, '2099-01-01T00:00:00Z']) {
      expect(render(bad)).toContain('待确认');
      expect(render(bad)).not.toContain('role="timer"');
      expect(render(bad)).toContain('16,000 RP');
    }
  });

  it('only calls the Cloudflare stats endpoint on demand and shares pending requests', async () => {
    const request = vi.fn(async () => Response.json(payload));
    const getStats = createRankedStatsService(request, () => now + 60 * 60_000);
    expect(request).not.toHaveBeenCalled();
    const first = getStats();
    expect(getStats(true)).toBe(first);
    expect(await first).toEqual({ data: stats, isStale: false });
    const url = 'https://apex-tracker-proxy.mmfan404.workers.dev/api/ranked-stats';
    const options = expect.objectContaining({ signal: expect.any(AbortSignal), credentials: 'omit', redirect: 'error' });
    expect(request).toHaveBeenCalledWith(url, options);
    await getStats();
    expect(request).toHaveBeenCalledTimes(1);
    await getStats(true);
    expect(request).toHaveBeenCalledTimes(2);
    expect(request).toHaveBeenLastCalledWith(url, options);
  });

  it('keeps the two distribution columns independent when PC cutoff data is missing', async () => {
    const data = { ...stats, predatorPlayers: 1300, predatorCutoffRp: null };
    const request = vi.fn(async () => Response.json({ ...data, isStale: true }));
    const getStats = createRankedStatsService(request, () => now);
    expect(await getStats()).toEqual({ data, isStale: true });
    expect(await getStats()).toEqual({ data, isStale: true });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('checks across a scheduled publication even if the last read was under five minutes ago', async () => {
    let clock = Date.parse('2026-05-15T12:11:00.000Z');
    const request = vi.fn(async () => Response.json(payload));
    const getStats = createRankedStatsService(request, () => clock);
    expect((await getStats()).isStale).toBe(false);
    clock += 60_000;
    expect((await getStats()).isStale).toBe(true);
    expect((await getStats()).isStale).toBe(true);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('marks the last successful result stale after failure and eventually discards it', async () => {
    let clock = now;
    const request = vi.fn(async () => new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json(payload));
    const getStats = createRankedStatsService(request, () => clock);
    await getStats();
    clock += 5 * 60_000;
    expect(await getStats()).toEqual({ data: stats, isStale: true });
    clock += 10 * 60 * 60_000;
    expect(await getStats()).toEqual({ data: stats, isStale: true });
    clock = Date.parse(stats.updatedAt) + STATS_MAX_AGE_MS;
    expect(await getStats()).toEqual({ data: null, isStale: false });
  });

  it('rejects malformed stats without inventing values', async () => {
    for (const bad of [
      { masterPlayers: -1 }, { masterPlayers: '30' }, { masterPlayers: 900, totalPlayers: 1_100 },
      { predatorPlayers: -1 }, { predatorCutoffRp: 0 }, { predatorCutoffRp: 2.5 },
      { fetchedAt: 'invalid' }, { fetchedAt: new Date(now + 120_000).toISOString() },
      { source: 'tracker.gg' }, { updatedAt: 'invalid' }, { isStale: 'false' }, { totalPlayers: 0 }
    ]) {
      const getStats = createRankedStatsService(async () => Response.json({ ...payload, ...bad }), () => now);
      expect((await getStats()).data).toBeNull();
    }
  });

  it('rechecks two minutes after the next scheduled run even after an off-cycle first fetch', () => {
    const fresh = { data: stats, isStale: false };
    const scheduled = Date.parse('2026-05-15T12:10:00.000Z');
    expect(now + nextStatsCheck(fresh, now)).toBe(scheduled + 120_000);
    expect(nextStatsCheck(fresh, scheduled)).toBe(120_000);
    expect(nextStatsCheck(fresh, scheduled + 120_000)).toBe(15 * 60_000);
    expect(nextStatsCheck(fresh, scheduled + 900_000)).toBe(15 * 60_000);
    const nearExpiry = Date.parse(stats.updatedAt) + STATS_MAX_AGE_MS - 5000;
    expect(nextStatsCheck({ ...fresh, isStale: true }, nearExpiry)).toBe(5000);
    expect(nextStatsCheck({ ...fresh, isStale: true }, nearExpiry + 5000)).toBe(15 * 60_000);
    expect(nextStatsCheck(undefined, now)).toBe(15 * 60_000);
  });

  it('keeps the source update in the footer and the collection time in its accessible tooltip', () => {
    const html = renderToStaticMarkup(createElement(RankedStatsView, {
      language: 'zh', data: stats, now, loading: false, retry: vi.fn()
    }));
    expect(html).toMatch(/tabindex="0" aria-describedby="rank-fetch-time">网页更新 /i);
    expect(html).toContain(`dateTime="${stats.updatedAt}"`);
    expect(html).toContain('id="rank-fetch-time" role="tooltip">云端抓取 ');
    expect(html).toContain(`dateTime="${stats.fetchedAt}"`);
  });

  it('shows separate percentages, the PC-only cutoff and both timestamps in both languages', () => {
    for (const language of ['zh', 'en'] as const) {
      const html = renderToStaticMarkup(createElement(RankedStatsView, {
        language, data: stats, now, loading: false, retry: vi.fn()
      }));
      expect(html).toContain(language === 'zh' ? '大师' : 'Master');
      expect(html).toContain(language === 'zh' ? '猎杀者' : 'Apex Predator');
      expect(html).toContain('0.00%');
      expect(html).toContain('0.04%');
      expect(html).toContain(language === 'zh' ? 'PC 猎杀线' : 'PC Predator cutoff');
      expect(html).toContain('16,000 RP');
      expect(html).toContain(STATS_URL);
      expect(html).toContain(stats.updatedAt);
      expect(html).toContain(stats.fetchedAt);
    }
  });
});
